import { z } from 'zod';

/** All times are whole frames. Ranges include the start frame and exclude the end frame. */
export const DEFAULT_FPS = 30;
export const MAX_FRAME = 10_000_000;

const id = z.string().min(1).max(100);
const position = z.number().int().min(0).max(MAX_FRAME);
const length = z.number().int().min(1).max(MAX_FRAME);

export const MAX_LAYERS = 10;
const layer = z
  .number()
  .int()
  .min(0)
  .max(MAX_LAYERS - 1);

export const CLIP_EFFECTS = ['flash', 'zoom punch', 'shake'] as const;
export const COLOR_LOOKS = ['none', 'black and white', 'warm', 'cool', 'vivid', 'faded'] as const;
/** How a clip arrives, over whatever is under it. */
export const TRANSITIONS = ['cut', 'fade', 'slide', 'wipe', 'zoom'] as const;
/** The shape a clip is trimmed to. */
export const MASKS = ['none', 'circle', 'oval', 'rounded', 'diamond'] as const;
export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4] as const;

/** How a clip sits in the frame. x and y are percentages of the frame, measured from its centre. */
export const transformSchema = z
  .object({
    x: z.number().min(-200).max(200),
    y: z.number().min(-200).max(200),
    scale: z.number().min(0.05).max(5),
    rotation: z.number().min(-360).max(360),
    opacity: z.number().min(0).max(1),
  })
  .strict();

/** A piece of a video, photo or music file placed on a track. */
export const clipSchema = z
  .object({
    id,
    mediaId: id,
    startFrame: position,
    sourceIn: position,
    sourceOut: length,
    sourceDurationInFrames: length,
    /** Video track only. Higher layers are drawn on top; missing means 0, the main layer. */
    layer: layer.optional(),
    transform: transformSchema.optional(),
    /** Set on photos, which have no moving source. */
    still: z.boolean().optional(),
    effects: z.array(z.enum(CLIP_EFFECTS)).max(CLIP_EFFECTS.length).optional(),
    look: z.enum(COLOR_LOOKS).optional(),
    transition: z.enum(TRANSITIONS).optional(),
    mask: z.enum(MASKS).optional(),
    /** The people in this clip are cut out, so that text can pass behind them. */
    cutout: z.boolean().optional(),
    /** 1 is as recorded, 0 is silent. */
    volume: z.number().min(0).max(1).optional(),
    /** Seconds. */
    fadeIn: z.number().min(0).max(5).optional(),
    fadeOut: z.number().min(0).max(5).optional(),
    /** Which part of a cropped video stays in view, in percent across and down the screen. */
    focus: z
      .object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) })
      .strict()
      .optional(),
    /**
     * Playback speed. sourceIn, sourceOut and sourceDurationInFrames are all counted after it
     * is applied, so the length on the timeline is still sourceOut - sourceIn.
     */
    speed: z.literal(SPEEDS).optional(),
  })
  .strict();

export const TEXT_FONTS = [
  'Segoe UI',
  'Impact',
  'Arial Black',
  'Bahnschrift',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'Segoe Script',
] as const;
export const TEXT_ANIMATIONS = ['none', 'fade', 'pop', 'slide up', 'typewriter'] as const;

/** Size is in pixels of a 1080 wide design. x and y are percentages from the frame's centre. */
export const textStyleSchema = z
  .object({
    font: z.enum(TEXT_FONTS),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    size: z.number().min(20).max(400),
    x: z.number().min(-100).max(100),
    y: z.number().min(-100).max(100),
    animation: z.enum(TEXT_ANIMATIONS),
  })
  .strict();

export const DEFAULT_TEXT_STYLE: z.infer<typeof textStyleSchema> = {
  font: 'Segoe UI',
  color: '#ffffff',
  size: 80,
  x: 0,
  y: 28,
  animation: 'none',
};

export const textItemSchema = z
  .object({
    id,
    text: z.string().min(1).max(500),
    startFrame: position,
    durationInFrames: length,
    /** Missing means the default style. */
    style: textStyleSchema.optional(),
    /** Drawn behind the people of cut-out clips on the main layer. */
    behind: z.boolean().optional(),
  })
  .strict();

export const tracksSchema = z
  .object({
    video: z.array(clipSchema),
    text: z.array(textItemSchema),
    music: z.array(clipSchema),
  })
  .strict();

export const ASPECTS = ['9:16', '16:9', '1:1', '4:5'] as const;
export const aspectSchema = z.enum(ASPECTS);
export type Aspect = z.infer<typeof aspectSchema>;

export const timelineSchema = z
  .object({
    version: z.literal(2),
    revision: z.number().int().min(0),
    fps: z.number().int().min(1).max(240),
    tracks: tracksSchema,
    /** Shape of the picture. Files saved before this existed are vertical. */
    aspect: aspectSchema.default('9:16'),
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
  z.object({ type: z.literal('move'), id, startFrame: position, layer: layer.optional() }).strict(),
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
export type Transform = z.infer<typeof transformSchema>;
export type TextStyle = z.infer<typeof textStyleSchema>;
export type ClipEffect = (typeof CLIP_EFFECTS)[number];
export type MaskShape = (typeof MASKS)[number];
export type ColorLook = (typeof COLOR_LOOKS)[number];
export type TextFont = TextStyle['font'];
export type TextItem = z.infer<typeof textItemSchema>;
export type Tracks = z.infer<typeof tracksSchema>;
export type TrackName = keyof Tracks;
export type Timeline = z.infer<typeof timelineSchema>;
export type Command = z.infer<typeof commandSchema>;
export type EditBatch = z.infer<typeof editBatchSchema>;
