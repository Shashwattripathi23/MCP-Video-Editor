import { z } from 'zod';

/** All times are whole frames. Ranges include the start frame and exclude the end frame. */
export const DEFAULT_FPS = 30;
export const MAX_FRAME = 10_000_000;

const id = z.string().min(1).max(100);
const position = z.number().int().min(0).max(MAX_FRAME);
const length = z.number().int().min(1).max(MAX_FRAME);

/** A piece of a video or music file placed on a track. */
export const clipSchema = z
  .object({
    id,
    mediaId: id,
    startFrame: position,
    sourceIn: position,
    sourceOut: length,
    sourceDurationInFrames: length,
  })
  .strict();

export const textItemSchema = z
  .object({
    id,
    text: z.string().min(1).max(500),
    startFrame: position,
    durationInFrames: length,
  })
  .strict();

export const tracksSchema = z
  .object({
    video: z.array(clipSchema),
    text: z.array(textItemSchema),
    music: z.array(clipSchema),
  })
  .strict();

export const timelineSchema = z
  .object({
    version: z.literal(2),
    revision: z.number().int().min(0),
    fps: z.number().int().min(1).max(240),
    tracks: tracksSchema,
  })
  .strict();

const addCommand = z.discriminatedUnion('track', [
  z.object({ type: z.literal('add'), track: z.literal('video'), item: clipSchema }).strict(),
  z.object({ type: z.literal('add'), track: z.literal('music'), item: clipSchema }).strict(),
  z.object({ type: z.literal('add'), track: z.literal('text'), item: textItemSchema }).strict(),
]);

export const commandSchema = z.discriminatedUnion('type', [
  addCommand,
  /** Moves one or both edges. On clips the source in and out points follow the edges. */
  z
    .object({
      type: z.literal('trim'),
      id,
      startFrame: position.optional(),
      endFrame: length.optional(),
    })
    .strict(),
  /** Cuts an item in two. The first half keeps the id, the second gets newId. */
  z.object({ type: z.literal('split'), id, atFrame: position, newId: id }).strict(),
  z.object({ type: z.literal('move'), id, startFrame: position }).strict(),
  z.object({ type: z.literal('delete'), id }).strict(),
]);

export const editBatchSchema = z
  .object({
    /** The revision the edits were planned against. */
    baseRevision: z.number().int().min(0),
    commands: z.array(commandSchema).min(1).max(200),
  })
  .strict();

export type Clip = z.infer<typeof clipSchema>;
export type TextItem = z.infer<typeof textItemSchema>;
export type Tracks = z.infer<typeof tracksSchema>;
export type TrackName = keyof Tracks;
export type Timeline = z.infer<typeof timelineSchema>;
export type Command = z.infer<typeof commandSchema>;
export type EditBatch = z.infer<typeof editBatchSchema>;
