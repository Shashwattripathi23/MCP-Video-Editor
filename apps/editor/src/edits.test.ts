import { applyEdits, createProject, type Command, type Tracks } from '@video-editor/timeline';
import { describe, expect, it } from 'vitest';
import {
  addMedia,
  changeSpeed,
  clampTrim,
  closeGaps,
  cutOnBeat,
  moveId,
  planMove,
  snap,
  timelineMarks,
} from './edits.js';

const media = {
  id: 'v',
  name: 'v.mp4',
  kind: 'video' as const,
  role: 'clip' as const,
  durationInFrames: 60,
};

const run = (commands: Command[], from = createProject()) =>
  applyEdits(from, { baseRevision: from.timeline.revision, commands });

/** Clips a, b and c, each 60 frames, back to back. */
const project = ['a', 'b', 'c'].reduce(
  (state, id) => run([addMedia(state.timeline.tracks, media, id)], state),
  createProject(),
);
const tracks = project.timeline.tracks;
const layout = (result: { video: Tracks['video'] }) =>
  result.video.map((clip) => `${clip.id}@${clip.startFrame}`);
const moved = (id: string, frame: number) =>
  layout(run(planMove(tracks, 'video', id, frame), project).timeline.tracks);

describe('planMove', () => {
  it('reorders without leaving a gap or an overlap', () => {
    expect(moved('a', 70)).toEqual(['b@0', 'a@60', 'c@120']);
    expect(moved('c', 0)).toEqual(['c@0', 'a@60', 'b@120']);
    expect(moved('a', 150)).toEqual(['b@0', 'c@60', 'a@120']);
  });

  it('moves freely into empty space, and ignores a drag that goes nowhere', () => {
    expect(moved('c', 300)).toEqual(['a@0', 'b@60', 'c@300']);
    expect(planMove(tracks, 'video', 'a', -20)).toEqual([]);
  });
});

describe('moveId', () => {
  it('moves an entry up or down and stays inside the list', () => {
    expect(moveId(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b']);
    expect(moveId(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'c', 'a']);
    expect(moveId(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    expect(moveId(['a', 'b'], 'x', 0)).toEqual(['a', 'b']);
  });
});

describe('clampTrim', () => {
  const [a, b] = tracks.video;

  it('stops at the neighbours, the source and one frame', () => {
    expect(clampTrim(tracks, 'video', a as never, 'end', 500)).toBe(60);
    expect(clampTrim(tracks, 'video', a as never, 'end', -5)).toBe(1);
    expect(clampTrim(tracks, 'video', b as never, 'start', 0)).toBe(60);
    expect(clampTrim(tracks, 'video', b as never, 'start', 500)).toBe(119);
  });
});

describe('adding and arranging', () => {
  it('cuts music to the video length', () => {
    const song = {
      id: 's',
      name: 's.mp3',
      kind: 'audio' as const,
      role: 'music' as const,
      durationInFrames: 9000,
    };
    const result = run([addMedia(tracks, song, 'm')], project);
    expect(result.timeline.tracks.music[0]).toMatchObject({ startFrame: 0, sourceOut: 180 });
  });

  it('puts a photo over the video at the playhead, clear of other photos', () => {
    const photo = { ...media, id: 'i', kind: 'image' as const, durationInFrames: 108_000 };
    const one = run([addMedia(tracks, photo, 'p', 30)], project);
    const two = run([addMedia(one.timeline.tracks, photo, 'q', 60)], one);
    const added = two.timeline.tracks.video.filter((item) => item.still);
    expect(added.map((item) => [item.startFrame, item.layer])).toEqual([
      [30, 1],
      [60, 2],
    ]);
    expect(closeGaps(two.timeline.tracks)).toEqual([]);
  });

  it('changes speed, keeping the same footage and moving the clips after it', () => {
    const slow = run(changeSpeed(tracks, 'a', 0.5), project);
    expect(layout(slow.timeline.tracks)).toEqual(['a@0', 'b@120', 'c@180']);
    expect(slow.timeline.tracks.video[0]).toMatchObject({
      sourceOut: 120,
      sourceDurationInFrames: 120,
      speed: 0.5,
    });
    const back = run(changeSpeed(slow.timeline.tracks, 'a', 1), slow);
    expect(back.timeline.tracks.video[0]).toMatchObject({ sourceOut: 60, speed: 1 });
    expect(layout(back.timeline.tracks)).toEqual(layout(tracks));
  });

  it('moves every cut onto a beat', () => {
    const beats = [25, 50, 75, 100, 125, 150, 175, 200];
    const cut = run(cutOnBeat(tracks, beats), project);
    const clips = cut.timeline.tracks.video;
    // 60 frames each: the ends want to be near 60, then 50 + 60, then 100 + 60. Sources stop at
    // 60 frames, so each takes the longest beat its footage reaches.
    expect(clips.map((item) => [item.startFrame, item.sourceOut - item.sourceIn])).toEqual([
      [0, 50],
      [50, 50],
      [100, 50],
    ]);
    expect(cutOnBeat(cut.timeline.tracks, beats)).toEqual([]);
  });

  it('cuts on a drop that is coming up, even if a beat is nearer', () => {
    const cut = run(cutOnBeat(tracks, [30, 60, 90, 120, 150, 180], [45]), project);
    expect(cut.timeline.tracks.video.map((item) => item.sourceOut - item.sourceIn)[0]).toBe(45);
  });

  it('places the beats of trimmed and moved music on the timeline', () => {
    const song = { ...media, id: 's', kind: 'audio' as const, role: 'music' as const, beats: [] };
    const clip = {
      id: 'm',
      mediaId: 's',
      startFrame: 100,
      sourceIn: 30,
      sourceOut: 90,
      sourceDurationInFrames: 300,
    };
    const music = { ...tracks, music: [clip] };
    expect(timelineMarks(music, [{ ...song, beats: [10, 40, 70, 95] }], 'beats')).toEqual([
      110, 140,
    ]);
  });

  it('puts sound effects at the playhead, on lanes that may overlap the music', () => {
    const song = { ...media, id: 's', kind: 'audio' as const, role: 'music' as const };
    const hit = { ...song, id: 'h', role: 'sound' as const, durationInFrames: 30 };
    let state = run([addMedia(tracks, song, 'm')], project);
    state = run([addMedia(state.timeline.tracks, hit, 'x', 10)], state);
    state = run([addMedia(state.timeline.tracks, hit, 'y', 20)], state);
    expect(state.timeline.tracks.music.map((c) => [c.id, c.startFrame, c.layer ?? 0])).toEqual([
      ['m', 0, 0],
      ['x', 10, 1],
      ['y', 20, 2],
    ]);
  });

  it('closes gaps', () => {
    const gappy = run([{ type: 'delete', id: 'a' }], project);
    const packed = run(closeGaps(gappy.timeline.tracks), gappy);
    expect(layout(packed.timeline.tracks)).toEqual(['b@0', 'c@60']);
  });

  it('snaps either edge to a nearby target', () => {
    expect(snap(58, 30, [60], 5)).toBe(60);
    expect(snap(33, 30, [60], 5)).toBe(30);
    expect(snap(40, 30, [60], 5)).toBe(40);
  });
});
