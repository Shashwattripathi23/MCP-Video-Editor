import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ADD_TEXT_PATH,
  addTextResult,
  addTextShape,
  EDITOR_HEADER,
  EDITS_PATH,
  editResult,
  EXPORT_PATH,
  exportStatus,
  FRAMES_PATH,
  framesResult,
  framesShape,
  MEDIA_PATH,
  mediaItemSchema,
  mediaListSchema,
  SOUND_NAMES,
  SOUNDS_PATH,
  TIMELINE_PATH,
  UNDO_PATH,
  type ExportStatus,
  type MediaItem,
} from '@video-editor/protocol';
import { editBatchSchema } from '@video-editor/timeline';
import { z } from 'zod';
import { INSTRUCTIONS } from './instructions.js';

/** Long enough to avoid many calls, well within Claude Desktop's limit of 240 seconds. */
const CHECK_WAIT_MS = 60_000;
/** The first still of a session builds the renderer, which takes a while. */
const REQUEST_TIMEOUT_MS = 180_000;

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });
const failure = (message: string) => ({ isError: true, ...text(message) });

/** Stateless: every tool call is forwarded to the project server. */
export function createMcpServer(projectServerUrl: string): McpServer {
  const server = new McpServer(
    { name: 'video-editor', version: '0.0.0' },
    { instructions: INSTRUCTIONS },
  );

  /** GET, or POST when there is a body. Throws with a message fit to show Claude. */
  const call = async (path: string, body?: unknown): Promise<unknown> => {
    let response: Response;
    try {
      response = await fetch(projectServerUrl + path, {
        ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }),
        headers: { 'content-type': 'application/json', [EDITOR_HEADER]: 'claude' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new Error(
        `Could not reach the project server at ${projectServerUrl}. ` +
          'Ask the user to start it with "pnpm dev".',
      );
    }
    const result = (await response.json()) as unknown;
    if (!response.ok) {
      throw new Error((result as { error?: string }).error ?? `Failed (${response.status})`);
    }
    return result;
  };

  /** Turns a thrown error into a tool error that Claude can read and act on. */
  const attempt = async <T>(work: () => Promise<T>) => {
    try {
      return await work();
    } catch (error) {
      return failure((error as Error).message);
    }
  };

  const describeMedia = (item: MediaItem) => ({
    mediaId: item.id,
    ...(item.number && { label: `Clip ${item.number}` }),
    file: item.name,
    role: item.role,
    kind: item.kind,
    durationInFrames: item.durationInFrames,
    ...(item.beats && { beats: item.beats, hits: item.hits, drops: item.drops }),
  });

  server.registerTool(
    'list_media',
    {
      title: 'List media',
      description:
        "The user's clips, photos, music and sound effects, the reference video (whose style to " +
        'copy; it cannot go on the timeline), and the names of the built-in sound effects.',
    },
    () =>
      attempt(async () => {
        const media = mediaListSchema.parse(await call(MEDIA_PATH));
        return text(
          JSON.stringify({ media: media.map(describeMedia), builtInSounds: SOUND_NAMES }),
        );
      }),
  );

  server.registerTool(
    'add_sound',
    {
      title: 'Get a built-in sound effect',
      description:
        'Makes a built-in sound effect usable and returns its mediaId. Then place it with ' +
        'apply_edits on the music track, on layer 1 or higher.',
      inputSchema: { name: z.enum(SOUND_NAMES) },
    },
    ({ name }) =>
      attempt(async () => {
        const item = mediaItemSchema.parse(await call(`${SOUNDS_PATH}/${name}`, {}));
        return text(JSON.stringify(describeMedia(item)));
      }),
  );

  server.registerTool(
    'get_timeline',
    {
      title: 'Read the timeline',
      description: 'The current timeline and its revision number.',
    },
    () =>
      attempt(async () => {
        const { timeline } = editResult.parse(await call(TIMELINE_PATH));
        return text(JSON.stringify(timeline));
      }),
  );

  server.registerTool(
    'apply_edits',
    {
      title: 'Edit the timeline',
      description:
        'Applies a batch of commands (add, trim, split, move, delete), all or none. ' +
        'baseRevision is the revision from get_timeline; if the user has edited since, the ' +
        'batch is refused: read the timeline again and redo it.',
      inputSchema: editBatchSchema.shape,
    },
    (batch) =>
      attempt(async () => {
        const { timeline } = editResult.parse(await call(EDITS_PATH, batch));
        return text(`Applied. The timeline is now at revision ${timeline.revision}.`);
      }),
  );

  server.registerTool(
    'undo',
    {
      title: 'Undo',
      description: 'Reverts the last batch, whether it was yours or the user’s.',
      inputSchema: { baseRevision: z.number().int().min(0) },
    },
    (input) =>
      attempt(async () => {
        const { timeline } = editResult.parse(await call(UNDO_PATH, input));
        return text(`Undone. The timeline is now at revision ${timeline.revision}.`);
      }),
  );

  server.registerTool(
    'get_frames',
    {
      title: 'See frames',
      description:
        'One picture showing several frames, four to a row, in the order listed. With mediaId: ' +
        'frames of that file. Without: frames of the edited timeline, as it will export.',
      inputSchema: framesShape,
    },
    (input) =>
      attempt(async () => {
        const { image, frames } = framesResult.parse(await call(FRAMES_PATH, input));
        return {
          content: [
            { type: 'text' as const, text: `Frames, in reading order: ${frames.join(', ')}` },
            { type: 'image' as const, data: image, mimeType: 'image/jpeg' },
          ],
        };
      }),
  );

  server.registerTool(
    'add_text',
    {
      title: 'Add text',
      description: 'Add one plain text item to the timeline. For styled text use apply_edits.',
      inputSchema: addTextShape,
    },
    (input) =>
      attempt(async () => {
        const { item, revision } = addTextResult.parse(await call(ADD_TEXT_PATH, input));
        return text(`Added "${item.text}" (id ${item.id}), revision ${revision}.`);
      }),
  );

  server.registerTool(
    'export',
    {
      title: 'Export MP4',
      description:
        'Start rendering the timeline to a full quality MP4 in the background. ' +
        'Follow it with check_export.',
    },
    () => attempt(async () => text(describeExport(await exportCall({})))),
  );

  const exportCall = async (body?: object): Promise<ExportStatus> =>
    exportStatus.parse(await call(EXPORT_PATH, body));

  server.registerTool(
    'check_export',
    {
      title: 'Check export',
      description:
        'Report export progress and the finished file. Waits up to a minute for it to finish.',
    },
    () =>
      attempt(async () => {
        const deadline = Date.now() + CHECK_WAIT_MS;
        let status = await exportCall();
        while (status.state === 'rendering' && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          // A request can be dropped while the server is busy preparing a render; ask again.
          status = await exportCall().catch(() => status);
        }
        return text(describeExport(status));
      }),
  );

  return server;
}

function describeExport(status: ExportStatus): string {
  switch (status.state) {
    case 'idle':
      return 'No export has been started.';
    case 'rendering':
      return `Rendering: ${Math.round(status.progress * 100)}%. Call check_export again.`;
    case 'done': {
      const size = (status.sizeBytes / 1e6).toFixed(1);
      return `Done: ${status.file} (${status.width}x${status.height}, ${status.fps} fps, ${size} MB).`;
    }
    case 'failed':
      return `The export failed: ${status.error}`;
  }
}
