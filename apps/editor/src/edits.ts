/** Turns editor gestures into timeline commands. Pure, so it can be tested without a browser. */
import type { MediaItem } from '@video-editor/protocol';
import {
  durationOf,
  endOf,
  layerOf,
  MAX_LAYERS,
  type Clip,
  type Command,
  type TextItem,
  type Tracks,
  type TrackName,
} from '@video-editor/timeline';

export type Item = Clip | TextItem;
export type Edge = 'start' | 'end';

const trackEnd = (items: Item[]) => Math.max(0, ...items.map(endOf));

const PHOTO_FRAMES = 90;
const PHOTO_SCALE = 0.7;

/** The lowest layer above the first with nothing in the way of the given stretch. */
function freeLayer(clips: Clip[], frame: number, length: number): number {
  const taken = (layer: number) =>
    clips.some(
      (clip) => layerOf(clip) === layer && frame < endOf(clip) && frame + length > clip.startFrame,
    );
  let layer = 1;
  while (layer < MAX_LAYERS - 1 && taken(layer)) layer++;
  return layer;
}

/**
 * Videos are appended to the main layer and music to its track, cut to the video's length.
 * A photo goes on top of the video at the playhead, on the lowest overlay layer that is free.
 */
export function addMedia(tracks: Tracks, media: MediaItem, id: string, frame = 0): Command {
  const file = { id, mediaId: media.id, sourceDurationInFrames: media.durationInFrames };
  if (media.role === 'sound') {
    // Effects go at the playhead, on a lane of their own above the music.
    const length = media.durationInFrames;
    const layer = freeLayer(tracks.music, frame, length);
    const item = { ...file, startFrame: frame, sourceIn: 0, sourceOut: length, layer };
    return { type: 'add', track: 'music', item };
  }
  if (media.kind === 'image') {
    const layer = freeLayer(tracks.video, frame, PHOTO_FRAMES);
    // Starting half way through its nominal length lets either edge be stretched.
    const sourceIn = Math.floor(media.durationInFrames / 2);
    const transform = { x: 0, y: 0, scale: PHOTO_SCALE, rotation: 0, opacity: 1 };
    const sourceOut = sourceIn + PHOTO_FRAMES;
    const item = { ...file, startFrame: frame, sourceIn, sourceOut, layer, transform, still: true };
    return { type: 'add', track: 'video', item };
  }

  const track = media.kind === 'video' ? 'video' : 'music';
  const main = tracks.video.filter((clip) => layerOf(clip) === 0);
  const song = tracks.music.filter((clip) => layerOf(clip) === 0);
  const startFrame = trackEnd(track === 'video' ? main : song);
  const room = trackEnd(tracks.video) - startFrame;
  const length = track === 'music' && room > 0 ? Math.min(room, media.durationInFrames) : null;
  return {
    type: 'add',
    track,
    item: { ...file, startFrame, sourceIn: 0, sourceOut: length ?? media.durationInFrames },
  };
}

/** The nearest target within reach of either edge of the moved item, or the frame unchanged. */
export function snap(frame: number, length: number, targets: number[], reach: number): number {
  let best = frame;
  let distance = reach + 1;
  for (const target of targets) {
    for (const candidate of [target, target - length]) {
      const gap = Math.abs(candidate - frame);
      if (candidate >= 0 && gap < distance) [best, distance] = [candidate, gap];
    }
  }
  return best;
}

/**
 * Moving text is free. A clip dropped on another one reorders the track: its old place closes,
 * and the clips from the drop point on make room.
 */
export function planMove(
  tracks: Tracks,
  track: TrackName,
  id: string,
  frame: number,
  layer?: number,
): Command[] {
  const all: Item[] = tracks[track];
  const moved = all.find((item) => item.id === id);
  const target = Math.max(0, frame);
  if (!moved) return [];
  // Changing layer just moves the clip; the server rejects it if that space is taken.
  if (layer !== undefined && layer !== layerOf(moved)) {
    return [{ type: 'move', id, startFrame: target, layer }];
  }
  if (target === moved.startFrame) return [];
  const items = all.filter((item) => layerOf(item) === layerOf(moved));

  const length = durationOf(moved);
  const others = items.filter((item) => item.id !== id);
  const overlaps = others.some(
    (other) => target < endOf(other) && target + length > other.startFrame,
  );
  if (track === 'text' || !overlaps) return [{ type: 'move', id, startFrame: target }];

  const closed = others.map((item) => ({
    item,
    start: item.startFrame > moved.startFrame ? item.startFrame - length : item.startFrame,
  }));
  const middle = target + length / 2;
  // Order by where things were on screen when the clip was dropped.
  const index = others.filter((item) => item.startFrame + durationOf(item) / 2 < middle).length;
  const before = closed[index - 1];
  const at = before
    ? before.start + durationOf(before.item)
    : Math.min(target, closed[0]?.start ?? target);

  let cursor = at + length;
  const starts = new Map([[id, at]]);
  closed.forEach(({ item, start }, position) => {
    const next = position < index ? start : Math.max(start, cursor);
    if (position >= index) cursor = next + durationOf(item);
    starts.set(item.id, next);
  });
  return items.flatMap((item) => {
    const startFrame = starts.get(item.id) ?? item.startFrame;
    return startFrame === item.startFrame ? [] : [{ type: 'move', id: item.id, startFrame }];
  });
}

/** Keeps a dragged edge inside the source material and clear of the neighbouring clips. */
export function clampTrim(
  tracks: Tracks,
  track: TrackName,
  item: Item,
  edge: Edge,
  frame: number,
): number {
  const others: Item[] =
    track === 'text'
      ? []
      : tracks[track].filter((o) => o.id !== item.id && layerOf(o) === layerOf(item));
  const clip = 'mediaId' in item ? item : null;
  if (edge === 'start') {
    const min = Math.max(
      0,
      clip ? item.startFrame - clip.sourceIn : 0,
      ...others.filter((o) => o.startFrame < item.startFrame).map(endOf),
    );
    return Math.min(Math.max(frame, min), endOf(item) - 1);
  }
  const max = Math.min(
    clip ? item.startFrame + clip.sourceDurationInFrames - clip.sourceIn : Infinity,
    ...others.filter((o) => o.startFrame > item.startFrame).map((o) => o.startFrame),
  );
  return Math.max(Math.min(frame, max), item.startFrame + 1);
}

/** The list with one entry moved to another position. */
export function moveId(ids: string[], id: string, to: number): string[] {
  const rest = ids.filter((other) => other !== id);
  if (rest.length === ids.length) return ids;
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id);
  return rest;
}

/**
 * Plays the same footage faster or slower. The clips after it on its layer move by the change
 * in length, so that they neither overlap it nor leave a hole.
 */
export function changeSpeed(tracks: Tracks, id: string, speed: Clip['speed'] & number): Command[] {
  const clip = tracks.video.find((item) => item.id === id);
  if (!clip || clip.still || speed === (clip.speed ?? 1)) return [];
  const ratio = (clip.speed ?? 1) / speed;
  const sourceDurationInFrames = Math.floor(
    Math.round(clip.sourceDurationInFrames * (clip.speed ?? 1)) / speed,
  );
  const sourceIn = Math.min(Math.round(clip.sourceIn * ratio), sourceDurationInFrames - 1);
  const length = Math.max(1, Math.round(durationOf(clip) * ratio));
  const sourceOut = Math.min(sourceIn + length, sourceDurationInFrames);
  const change = sourceOut - sourceIn - durationOf(clip);
  const later = tracks.video.filter(
    (other) => layerOf(other) === layerOf(clip) && other.startFrame >= endOf(clip),
  );
  return [
    { type: 'delete', id },
    ...later.map((other) => ({
      type: 'move' as const,
      id: other.id,
      startFrame: other.startFrame + change,
    })),
    {
      type: 'add',
      track: 'video',
      item: { ...clip, speed, sourceIn, sourceOut, sourceDurationInFrames },
    },
  ];
}

/** Where the music's beats, hits or drops fall, in timeline frames. */
export function timelineMarks(
  tracks: Tracks,
  media: MediaItem[],
  kind: 'beats' | 'hits' | 'drops',
): number[] {
  return tracks.music.flatMap((clip) =>
    (media.find((item) => item.id === clip.mediaId)?.[kind] ?? [])
      .filter((beat) => beat >= clip.sourceIn && beat < clip.sourceOut)
      .map((beat) => clip.startFrame + beat - clip.sourceIn),
  );
}

/** A cut nearer to the one before than this would only be a flicker. */
const SHORTEST_SHOT = 6;

/**
 * Lays the main layer's clips end to end, each cut moved to the mark nearest to where the clip
 * would have ended. A drop coming up takes precedence, so that no drop is left without a cut. A
 * clip with no mark in reach of its footage keeps its length.
 */
export function cutOnBeat(tracks: Tracks, marks: number[], drops: number[] = []): Command[] {
  const main = tracks.video.filter((clip) => layerOf(clip) === 0);
  let cursor = main[0]?.startFrame ?? 0;
  return main.flatMap((clip): Command[] => {
    const start = cursor;
    const wanted = start + durationOf(clip);
    const longest = start + clip.sourceDurationInFrames - clip.sourceIn;
    const reachable = (mark: number) => mark >= start + SHORTEST_SHOT && mark <= longest;
    const drop = drops.find((mark) => reachable(mark) && mark <= wanted + durationOf(clip) / 2);
    const nearest = marks
      .filter(reachable)
      .reduce<number | null>(
        (best, mark) =>
          best === null || Math.abs(mark - wanted) < Math.abs(best - wanted) ? mark : best,
        null,
      );
    const end = drop ?? nearest;
    cursor = end ?? wanted;
    const move: Command[] =
      start === clip.startFrame ? [] : [{ type: 'move', id: clip.id, startFrame: start }];
    return cursor === wanted ? move : [...move, { type: 'trim', id: clip.id, endFrame: cursor }];
  });
}

/** Packs the main layer's clips together from the first frame. Overlays stay where they are. */
export function closeGaps({ video }: Tracks): Command[] {
  let cursor = 0;
  const main = video.filter((clip) => layerOf(clip) === 0);
  return main.flatMap((clip) => {
    const startFrame = cursor;
    cursor += durationOf(clip);
    return startFrame === clip.startFrame ? [] : [{ type: 'move', id: clip.id, startFrame }];
  });
}
