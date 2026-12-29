import { z } from 'zod';
import { applyCommand, assertValid } from './commands.js';
import { EditError } from './errors.js';
import {
  DEFAULT_FPS,
  textItemSchema,
  timelineSchema,
  tracksSchema,
  type EditBatch,
  type Timeline,
} from './schema.js';

export const UNDO_LIMIT = 100;

/** What is saved to disk: the timeline plus the track states that undo returns to. */
export const projectSchema = z
  .object({ timeline: timelineSchema, undoStack: z.array(tracksSchema).max(UNDO_LIMIT) })
  .strict();
export type Project = z.infer<typeof projectSchema>;

export function createProject(fps: number = DEFAULT_FPS): Project {
  return {
    timeline: { version: 2, revision: 0, fps, tracks: { video: [], text: [], music: [] } },
    undoStack: [],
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
          tracks: { video: [], text: old.data.texts, music: [] },
        },
        undoStack: [],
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
