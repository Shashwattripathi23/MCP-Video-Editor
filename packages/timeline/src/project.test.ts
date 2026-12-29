import { describe, expect, it } from 'vitest';
import { durationOf } from './commands.js';
import {
  applyEdits,
  createProject,
  parseProject,
  undo,
  UNDO_LIMIT,
  type Project,
} from './project.js';
import { editBatchSchema, type Clip, type Command } from './schema.js';

const clip = (id: string, startFrame: number, sourceIn = 30, sourceOut = 90): Clip => ({
  id,
  mediaId: `${id}.mp4`,
  startFrame,
  sourceIn,
  sourceOut,
  sourceDurationInFrames: 300,
});
const title = { id: 't', text: 'Title', startFrame: 0, durationInFrames: 90 };

const run = (project: Project, ...commands: Command[]) =>
  applyEdits(project, { baseRevision: project.timeline.revision, commands });

/** Two back-to-back clips, a title and a song. */
const base = run(
  createProject(),
  { type: 'add', track: 'video', item: clip('a', 0) },
  { type: 'add', track: 'video', item: clip('b', 60) },
  { type: 'add', track: 'text', item: title },
  { type: 'add', track: 'music', item: clip('m', 0, 0, 300) },
);
const video = (project: Project) => project.timeline.tracks.video;

const everyCommand: [string, Command][] = [
  ['add video', { type: 'add', track: 'video', item: clip('c', 120) }],
  ['add text', { type: 'add', track: 'text', item: { ...title, id: 'u' } }],
  ['add music', { type: 'add', track: 'music', item: clip('n', 300) }],
  ['trim clip', { type: 'trim', id: 'a', startFrame: 10, endFrame: 50 }],
  ['trim text', { type: 'trim', id: 't', endFrame: 45 }],
  ['split clip', { type: 'split', id: 'a', atFrame: 20, newId: 'a2' }],
  ['split text', { type: 'split', id: 't', atFrame: 30, newId: 't2' }],
  ['split music', { type: 'split', id: 'm', atFrame: 100, newId: 'm2' }],
  ['move', { type: 'move', id: 'b', startFrame: 200 }],
  ['delete', { type: 'delete', id: 'a' }],
];

describe('every command and its undo', () => {
  it.each(everyCommand)('%s', (_name, command) => {
    const snapshot = structuredClone(base);
    const edited = run(base, command);
    expect(edited.timeline.revision).toBe(2);
    expect(edited.timeline.tracks).not.toEqual(base.timeline.tracks);
    expect(base).toEqual(snapshot);

    const reverted = undo(edited, 2);
    expect(reverted.timeline.tracks).toEqual(base.timeline.tracks);
    expect(reverted.timeline.revision).toBe(3);
    expect(reverted.undoStack).toEqual(base.undoStack);
  });
});

describe('command results', () => {
  it('keeps tracks in time order', () => {
    const moved = run(base, { type: 'move', id: 'a', startFrame: 500 });
    expect(video(moved).map((item) => item.id)).toEqual(['b', 'a']);
  });

  it('moves the source points with the trimmed edges', () => {
    const trimmed = run(base, { type: 'trim', id: 'a', startFrame: 10, endFrame: 50 });
    expect(video(trimmed)[0]).toMatchObject({ startFrame: 10, sourceIn: 40, sourceOut: 80 });
  });

  it('splits into two halves that cover the same source', () => {
    const [first, second] = video(run(base, { type: 'split', id: 'a', atFrame: 20, newId: 'a2' }));
    expect(first).toMatchObject({ id: 'a', startFrame: 0, sourceIn: 30, sourceOut: 50 });
    expect(second).toMatchObject({ id: 'a2', startFrame: 20, sourceIn: 50, sourceOut: 90 });
    expect([first, second].reduce((sum, item) => sum + (item ? durationOf(item) : 0), 0)).toBe(60);
  });
});

describe('batches', () => {
  it('may overlap part way through, as when swapping two clips', () => {
    const swapped = run(
      base,
      { type: 'move', id: 'a', startFrame: 60 },
      { type: 'move', id: 'b', startFrame: 0 },
    );
    expect(video(swapped).map((item) => item.id)).toEqual(['b', 'a']);
  });

  it('apply all or none', () => {
    const snapshot = structuredClone(base);
    expect(() => run(base, { type: 'delete', id: 'a' }, { type: 'delete', id: 'missing' })).toThrow(
      'No item with id missing',
    );
    expect(base).toEqual(snapshot);
  });

  it.each<[string, Command, string]>([
    ['overlap', { type: 'move', id: 'b', startFrame: 30 }, 'overlap'],
    ['reused id', { type: 'add', track: 'text', item: { ...title, id: 'a' } }, 'already in use'],
    ['reused split id', { type: 'split', id: 'a', atFrame: 20, newId: 'b' }, 'already in use'],
    ['split at an edge', { type: 'split', id: 'a', atFrame: 60, newId: 'x' }, 'not inside'],
    ['empty trim', { type: 'trim', id: 'a' }, 'needs'],
    ['inverted trim', { type: 'trim', id: 't', startFrame: 90 }, 'at least 1 frame'],
    ['before source', { type: 'trim', id: 'm', startFrame: 0, endFrame: 400 }, 'end of its source'],
  ])('rejects %s', (_name, command, message) => {
    expect(() => run(base, command)).toThrow(message);
  });

  it('rejects extending a clip before the start of its source', () => {
    const later = run(base, { type: 'move', id: 'b', startFrame: 200 });
    expect(() => run(later, { type: 'trim', id: 'b', startFrame: 100 })).toThrow(
      'before its start',
    );
  });

  it('rejects fractional frames and unknown fields', () => {
    const batch = (command: object) =>
      editBatchSchema.safeParse({ baseRevision: 0, commands: [command] }).success;
    expect(batch({ type: 'move', id: 'a', startFrame: 1 })).toBe(true);
    expect(batch({ type: 'move', id: 'a', startFrame: 1.5 })).toBe(false);
    expect(batch({ type: 'move', id: 'a', startFrame: 1, extra: true })).toBe(false);
  });
});

describe('revisions and undo', () => {
  it('rejects edits and undo based on an outdated timeline', () => {
    const stale = { baseRevision: 0, commands: [{ type: 'delete' as const, id: 'a' }] };
    expect(() => applyEdits(base, stale)).toThrow('revision 1');
    expect(() => undo(base, 0)).toThrow('revision 1');
  });

  it('undoes a whole batch at once, then reports an empty history', () => {
    const empty = undo(base, 1);
    expect(empty.timeline.tracks).toEqual(createProject().timeline.tracks);
    expect(() => undo(empty, 2)).toThrow('nothing to undo');
  });

  it('limits the history', () => {
    let project = base;
    for (let i = 0; i <= UNDO_LIMIT; i++) {
      project = run(project, { type: 'move', id: 'b', startFrame: 100 + i });
    }
    expect(project.undoStack).toHaveLength(UNDO_LIMIT);
  });
});

describe('parseProject', () => {
  it('round-trips a saved project', () => {
    expect(parseProject(JSON.parse(JSON.stringify(base)))).toEqual(base);
  });

  it('upgrades a Phase 0 file', () => {
    const upgraded = parseProject({ version: 1, revision: 4, fps: 30, texts: [title] });
    expect(upgraded.timeline).toMatchObject({ version: 2, revision: 4 });
    expect(upgraded.timeline.tracks.text).toEqual([title]);
  });

  it('rejects broken files', () => {
    expect(() => parseProject({ version: 9 })).toThrow();
    const overlapping = structuredClone(base);
    Object.assign(overlapping.timeline.tracks.video[1] ?? {}, { startFrame: 0 });
    expect(() => parseProject(overlapping)).toThrow('overlap');
  });
});
