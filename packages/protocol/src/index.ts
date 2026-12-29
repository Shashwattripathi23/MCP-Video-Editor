import type { Timeline } from '@video-editor/timeline';
import { z } from 'zod';

export const DEFAULT_PORT = 4747;
export const SERVER_HOST = '127.0.0.1';
export const WS_PATH = '/ws';
export const ADD_TEXT_PATH = '/api/tools/add_text';

const frame = z.number().int().max(10_000_000);

/** Field shapes, exported so the MCP server can publish them as the tool's input schema. */
export const addTextShape = {
  text: z.string().trim().min(1).max(500).describe('The text to show'),
  startFrame: frame.min(0).default(0).describe('First frame the text is visible (30 fps)'),
  durationInFrames: frame.min(1).default(90).describe('How many frames it stays (30 fps)'),
};
export const addTextInput = z.object(addTextShape).strict();
export type AddTextInput = z.input<typeof addTextInput>;

const textItem = z.object({
  id: z.string(),
  text: z.string(),
  startFrame: z.number().int().min(0),
  durationInFrames: z.number().int().min(1),
});

export const timelineSchema: z.ZodType<Timeline> = z.object({
  version: z.literal(1),
  revision: z.number().int().min(0),
  fps: z.number().int().min(1),
  texts: z.array(textItem),
});

export const addTextResult = z.object({ item: textItem, revision: z.number().int() });
export type AddTextResult = z.infer<typeof addTextResult>;

/** Sent over the WebSocket on connect and after every change. */
export const serverMessage = z.object({ type: z.literal('timeline'), timeline: timelineSchema });
export type ServerMessage = z.infer<typeof serverMessage>;
