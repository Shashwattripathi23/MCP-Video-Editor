import { z } from 'zod';
import { applyCommand, assertValid } from './commands.js';
import { EditError } from './errors.js';
import {
  DEFAULT_FPS,
  textItemSchema,
  timelineSchema,
  tracksSchema,
  type Aspect,
  type EditBatch,
  type Timeline,
  type Tracks,
} from './schema.js';

export const UNDO_LIMIT = 100;

/** What is saved to disk: the timeline plus the track states that undo and redo return to. */
export const projectSchema = z
  .object({
    timeline: timelineSchema,
    undoStack: z.array(tracksSchema).max(UNDO_LIMIT),
    redoStack: z.array(tracksSchema).max(UNDO_LIMIT).default([]),
  })
  .strict();
export type Project = z.infer<typeof projectSchema>;

export function createProject(fps: number = DEFAULT_FPS): Project {
  return {
    timeline: {
      version: 2,
      revision: 0,
      fps,
      aspect: '9:16',
      tracks: { video: [], text: [], music: [] },
    },
    undoStack: [],
    redoStack: [],
  };
}

/** Applies a batch all or none. The whole batch is one revision and one undo step. */
export function applyEdits(project: Project, { baseRevision, commands }: EditBatch): Project {
  const { timeline } = project;
  assertCurrent(timeline, baseRevision);
  const tracks = assertValid(commands.reduce(applyCommand, timeline.tracks));
  return {
    timeline: { ...timeline, revision: timeline.revision + 1, tracks },
    undoStack: [...project.undoStack, timeline.tracks].slice(-UNDO_LIMIT),
    // A new edit starts a new future.
    redoStack: [],
  };
}

/** Restores the tracks from before the last batch. The revision still moves forward. */
export function undo(project: Project, baseRevision: number): Project {
  const { timeline, undoStack } = project;
  assertCurrent(timeline, baseRevision);
  const tracks = undoStack.at(-1);
  if (!tracks) throw new EditError('nothing_to_undo', 'There is nothing to undo');
  return {
    timeline: { ...timeline, revision: timeline.revision + 1, tracks },
    undoStack: undoStack.slice(0, -1),
    redoStack: [...project.redoStack, timeline.tracks].slice(-UNDO_LIMIT),
  };
}

/** Puts back what the last undo took away. */
export function redo(project: Project, baseRevision: number): Project {
  const { timeline, redoStack } = project;
  assertCurrent(timeline, baseRevision);
  const tracks = redoStack.at(-1);
  if (!tracks) throw new EditError('nothing_to_undo', 'There is nothing to redo');
  return {
    timeline: { ...timeline, revision: timeline.revision + 1, tracks },
    undoStack: [...project.undoStack, timeline.tracks].slice(-UNDO_LIMIT),
    redoStack: redoStack.slice(0, -1),
  };
}

/** A project setting rather than an edit, so it is not part of the undo history. */
export function setAspect(project: Project, baseRevision: number, aspect: Aspect): Project {
  const { timeline } = project;
  assertCurrent(timeline, baseRevision);
  return { ...project, timeline: { ...timeline, revision: timeline.revision + 1, aspect } };
}

/**
 * Takes a deleted file's clips off the timeline and out of the undo history, so that undo can
 * never bring back a clip whose file is gone.
 */
export function removeMedia(project: Project, mediaId: string): Project {
  const strip = (tracks: Tracks): Tracks => ({
    ...tracks,
    video: tracks.video.filter((clip) => clip.mediaId !== mediaId),
    music: tracks.music.filter((clip) => clip.mediaId !== mediaId),
  });
  const { timeline } = project;
  const tracks = strip(timeline.tracks);
  const used = JSON.stringify(tracks) !== JSON.stringify(timeline.tracks);
  // Drop the undo steps that would no longer change anything.
  const states = [...project.undoStack.map(strip), tracks].map((state) => JSON.stringify(state));
  const undoStack = project.undoStack
    .map(strip)
    .filter((_, index) => states[index] !== states[index + 1]);
  return {
    timeline: used ? { ...timeline, revision: timeline.revision + 1, tracks } : timeline,
    undoStack,
    redoStack: project.redoStack.map(strip),
  };
}

/** The Phase 0 file format, which held text only. */
const version1Schema = z.object({
  version: z.literal(1),
  revision: z.number().int().min(0),
  fps: z.number().int().min(1),
  texts: z.array(textItemSchema),
});

/** Reads a saved project, upgrading older formats. Throws on anything else. */
export function parseProject(data: unknown): Project {
  const old = version1Schema.safeParse(data);
  const project = old.success
    ? {
        timeline: {
          version: 2 as const,
          revision: old.data.revision,
          fps: old.data.fps,
          aspect: '9:16' as const,
          tracks: { video: [], text: old.data.texts, music: [] },
        },
        undoStack: [],
        redoStack: [],
      }
    : projectSchema.parse(data);
  assertValid(project.timeline.tracks);
  return project;
}

function assertCurrent(timeline: Timeline, baseRevision: number): void {
  if (baseRevision !== timeline.revision) {
    throw new EditError(
      'stale_revision',
      `The timeline is at revision ${timeline.revision}, but the edit was based on ${baseRevision}. Read it again and retry.`,
    );
  }
}
