import { aspectSchema, textItemSchema, timelineSchema } from '@video-editor/timeline';
import { z } from 'zod';

export const DEFAULT_PORT = 4747;
export const SERVER_HOST = '127.0.0.1';
export const WS_PATH = '/ws';
/** POST the raw file with ?name= to import it; GET /api/media/<id>/proxy or /thumb to read. */
export const MEDIA_PATH = '/api/media';
export const ADD_TEXT_PATH = '/api/tools/add_text';
/** Body: an edit batch from @video-editor/timeline. */
export const EDITS_PATH = '/api/edits';
export const UNDO_PATH = '/api/undo';
/** Takes the same body as undo. */
export const REDO_PATH = '/api/redo';
/** POST the ids of all clips in their new order. */
export const ORDER_PATH = '/api/media/order';
export const orderInput = z.object({ ids: z.array(z.string()).max(10_000) }).strict();
/** The built-in sound effects. GET <path>/<name> plays one; POST <path>/<name> imports it. */
export const SOUND_NAMES = [
  'whoosh',
  'whoosh-fast',
  'whoosh-bamboo',
  'whoosh-ethereal',
  'riser',
  'breathy-riser',
  'riser-impact',
  'impact',
  'impact-short',
  'low-impact',
  'hybrid-hit',
  'sub-drop',
  'downlifter',
  'lunar-downlifter',
  'noise-sweep',
  'scifi-transition',
  'reverse-cymbal',
  'reverse-piano',
  'glitch',
  'tape-stop',
  'vinyl-rewind',
  'scratch',
  'crash',
  'drumroll',
  'dark-title',
] as const;
export type SoundName = (typeof SOUND_NAMES)[number];
export const SOUNDS_PATH = '/api/sounds';
/** GET the current timeline. GET MEDIA_PATH lists the imported files. */
export const TIMELINE_PATH = '/api/timeline';
/** Marks a request as Claude's, so that the editor can show what it changed. */
export const EDITOR_HEADER = 'x-edited-by';

/** POST for stills of one file (mediaId) or of the timeline. */
export const FRAMES_PATH = '/api/frames';
export const framesShape = {
  mediaId: z.string().optional().describe('A video or photo. Leave out to see the timeline.'),
  frames: z
    .array(z.number().int().min(0))
    .min(1)
    .max(16)
    .optional()
    .describe('Which frames (30 fps). Leave out for 12 spread evenly.'),
};
export const framesInput = z.object(framesShape).strict();
export type FramesInput = z.infer<typeof framesInput>;
export const framesResult = z.object({ image: z.string(), frames: z.array(z.number().int()) });
export type FramesResult = z.infer<typeof framesResult>;

export const SETTINGS_PATH = '/api/settings';
/** POST {} starts an export, GET reports it; GET <path>/file downloads the finished MP4. */
export const EXPORT_PATH = '/api/export';

export const exportInput = z.object({}).strict();
export const exportStatus = z.discriminatedUnion('state', [
  z.object({ state: z.literal('idle') }),
  z.object({ state: z.literal('rendering'), progress: z.number().min(0).max(1) }),
  z.object({
    state: z.literal('done'),
    file: z.string(),
    width: z.number().int(),
    height: z.number().int(),
    fps: z.number(),
    sizeBytes: z.number().int(),
  }),
  z.object({ state: z.literal('failed'), error: z.string() }),
]);
export type ExportStatus = z.infer<typeof exportStatus>;

export const settingsInput = z
  .object({ baseRevision: z.number().int().min(0), aspect: aspectSchema })
  .strict();

export const undoInput = z.object({ baseRevision: z.number().int().min(0) }).strict();
export const editResult = z.object({ timeline: timelineSchema });

const frame = z.number().int().max(10_000_000);

/** Field shapes, exported so the MCP server can publish them as the tool's input schema. */
export const addTextShape = {
  text: z.string().trim().min(1).max(500).describe('The text to show'),
  startFrame: frame.min(0).default(0).describe('First frame the text is visible (30 fps)'),
  durationInFrames: frame.min(1).default(90).describe('How many frames it stays (30 fps)'),
};
export const addTextInput = z.object(addTextShape).strict();
export type AddTextInput = z.input<typeof addTextInput>;

export const addTextResult = z.object({ item: textItemSchema, revision: z.number().int() });
export type AddTextResult = z.infer<typeof addTextResult>;

export const mediaItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['video', 'audio', 'image']),
  /** A clip to edit with, a music file, or a video to be analyzed. */
  role: z.enum(['clip', 'music', 'sound', 'reference']),
  /** Set on clips only: their place in the list, so deleting or rearranging renumbers them. */
  number: z.number().int().min(1).optional(),
  /** Person cut-out: 0 to 1 while being made, 1 when ready, -1 if it failed. */
  cutout: z.number().min(-1).max(1).optional(),
  /** Music only: the frames, from the start of the file, where the beats fall. */
  beats: z.array(z.number().int().min(0)).optional(),
  /** Music only: every sharp sound, and where the song drops. Counted like beats. */
  hits: z.array(z.number().int().min(0)).optional(),
  drops: z.array(z.number().int().min(0)).optional(),
  durationInFrames: z.number().int().min(1),
});
export type MediaItem = z.infer<typeof mediaItemSchema>;
export const mediaListSchema = z.array(mediaItemSchema);

/** Sent over the WebSocket on connect and after every change. */
export const serverMessage = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('timeline'),
    timeline: timelineSchema,
    /** Ids of the items Claude added or altered in this change. */
    changed: z.array(z.string()).optional(),
  }),
  z.object({ type: z.literal('media'), items: mediaListSchema }),
]);
export type ServerMessage = z.infer<typeof serverMessage>;
