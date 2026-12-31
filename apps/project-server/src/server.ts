import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, extname } from 'node:path';
import {
  ADD_TEXT_PATH,
  addTextInput,
  EDITS_PATH,
  EXPORT_PATH,
  exportInput,
  SETTINGS_PATH,
  SOUND_NAMES,
  SOUNDS_PATH,
  settingsInput,
  MEDIA_PATH,
  ORDER_PATH,
  EDITOR_HEADER,
  FRAMES_PATH,
  framesInput,
  TIMELINE_PATH,
  REDO_PATH,
  orderInput,
  UNDO_PATH,
  undoInput,
  SERVER_HOST,
  WS_PATH,
  type AddTextResult,
  type MediaItem,
  type ServerMessage,
} from '@video-editor/protocol';
import { MediaError } from '@video-editor/media';
import {
  applyEdits,
  EditError,
  editBatchSchema,
  redo,
  removeMedia,
  setAspect,
  undo,
  type EditErrorCode,
  type Project,
  type Timeline,
} from '@video-editor/timeline';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { changedIds } from './changes.js';
import { Exporter } from './exporter.js';
import { contactSheet } from './frames.js';
import { MediaLibrary, soundFile, type MediaFile } from './library.js';
import { serveFile } from './serveFile.js';
import { ProjectStore } from './store.js';

const MAX_BODY_BYTES = 256 * 1024;
const MAX_UPLOAD_BYTES = 8 * 1024 ** 3;
const MEDIA_ITEM = new RegExp(`^${MEDIA_PATH}/([0-9a-f-]{36})$`);
const MEDIA_FILE = new RegExp(`^${MEDIA_PATH}/([0-9a-f-]{36})/(proxy|thumb|original|cutout)$`);
const CUTOUT_START = new RegExp(`^${MEDIA_PATH}/([0-9a-f-]{36})/cutout$`);
const EDIT_ERROR_STATUS: Record<EditErrorCode, number> = {
  stale_revision: 409,
  nothing_to_undo: 409,
  invalid_edit: 422,
};

export interface ProjectServerOptions {
  projectFile: string;
  /** 0 picks a free port. */
  port: number;
  /** Browser origins allowed to connect. Requests without an Origin are local programs. */
  allowedOrigins: readonly string[];
}

export interface ProjectServer {
  url: string;
  close(): Promise<void>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function startProjectServer(options: ProjectServerOptions): Promise<ProjectServer> {
  const store = await ProjectStore.open(options.projectFile);
  const library = await MediaLibrary.open(
    options.projectFile.replace(/(\.json)?$/, '.media'),
    store.current.fps,
  );
  let port = options.port;
  const exporter = new Exporter(
    options.projectFile.replace(/(\.json)?$/, '.exports'),
    library,
    () => `http://${SERVER_HOST}:${port}`,
  );

  // Any web page can reach 127.0.0.1, so check Host (DNS rebinding) and Origin (cross-site).
  const isTrusted = (request: IncomingMessage): boolean => {
    const { host, origin } = request.headers;
    if (host !== `${SERVER_HOST}:${port}` && host !== `localhost:${port}`) return false;
    return origin === undefined || options.allowedOrigins.includes(origin);
  };

  const http = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (error instanceof HttpError) return send(response, error.status, { error: error.message });
      if (error instanceof EditError) {
        const status = EDIT_ERROR_STATUS[error.code];
        return send(response, status, { error: error.message, code: error.code });
      }
      if (error instanceof MediaError) return send(response, 422, { error: error.message });
      console.error(error);
      send(response, 500, { error: 'The edit could not be saved' });
    });
  });

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!isTrusted(request)) throw new HttpError(403, 'Forbidden');
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (request.method === 'DELETE') {
      const id = MEDIA_ITEM.exec(url.pathname)?.[1];
      if (!id || !library.has(id)) throw new HttpError(404, 'Not found');
      if (exporter.status.state === 'rendering') {
        throw new HttpError(409, 'Wait for the export to finish before deleting files');
      }
      // Out of the library first, so no new clip of it can be added meanwhile.
      await library.remove(id);
      await store.apply((project) => removeMedia(project, id));
      return send(response, 200, {});
    }
    if (request.method === 'GET' && url.pathname === EXPORT_PATH) {
      return send(response, 200, exporter.status);
    }
    if (request.method === 'GET' && url.pathname === `${EXPORT_PATH}/file`) {
      const { file } = exporter;
      if (!file) throw new HttpError(404, 'No finished export');
      response.setHeader('content-disposition', `attachment; filename="${basename(file)}"`);
      return serveFile(request, response, file, 'video/mp4');
    }
    if (request.method === 'GET' && url.pathname.startsWith(`${SOUNDS_PATH}/`)) {
      const name = SOUND_NAMES.find((n) => url.pathname === `${SOUNDS_PATH}/${n}`);
      if (!name) throw new HttpError(404, 'Not found');
      return serveFile(request, response, soundFile(name), 'audio/mpeg');
    }
    if (request.method === 'GET' && url.pathname === TIMELINE_PATH) {
      return send(response, 200, { timeline: store.current });
    }
    if (request.method === 'GET' && url.pathname === MEDIA_PATH) {
      return send(response, 200, library.list);
    }
    if (request.method === 'GET') {
      const [, id, file] = MEDIA_FILE.exec(url.pathname) ?? [];
      const path = id && library.pathOf(id, file as MediaFile);
      if (!path) throw new HttpError(404, 'Not found');
      const type = file === 'thumb' ? 'image/jpeg' : contentType(path);
      return serveFile(request, response, path, type);
    }
    if (request.method === 'POST' && url.pathname === MEDIA_PATH) {
      // Not a form content type, so other websites cannot send it without a preflight.
      if (request.headers['content-type'] !== 'application/octet-stream') {
        throw new HttpError(415, 'Expected application/octet-stream');
      }
      if (Number(request.headers['content-length'] ?? 0) > MAX_UPLOAD_BYTES) {
        throw new HttpError(413, 'File too large');
      }
      const name = url.searchParams.get('name');
      if (!name) throw new HttpError(400, 'Missing ?name=');
      const role = url.searchParams.get('role');
      const as = role === 'reference' || role === 'sound' ? role : undefined;
      return send(response, 201, await library.import(name, request, as));
    }

    const cutout = request.method === 'POST' && CUTOUT_START.exec(url.pathname)?.[1];
    if (cutout) {
      // Requiring JSON means other websites cannot send this without a preflight.
      if (!request.headers['content-type']?.startsWith('application/json')) {
        throw new HttpError(415, 'Expected application/json');
      }
      if (!library.has(cutout)) throw new HttpError(404, 'Not found');
      library.startCutout(cutout);
      return send(response, 202, {});
    }

    const sound = url.pathname.startsWith(`${SOUNDS_PATH}/`)
      ? SOUND_NAMES.find((name) => url.pathname === `${SOUNDS_PATH}/${name}`)
      : undefined;
    if (sound && request.method === 'POST') {
      // Requiring JSON means other websites cannot send this without a preflight.
      if (!request.headers['content-type']?.startsWith('application/json')) {
        throw new HttpError(415, 'Expected application/json');
      }
      return send(response, 200, await library.addSound(sound));
    }

    const route = request.method === 'POST' ? routes.get(request.url ?? '') : undefined;
    if (!route) throw new HttpError(404, 'Not found');
    if (!request.headers['content-type']?.startsWith('application/json')) {
      throw new HttpError(415, 'Expected application/json');
    }
    const byClaude = request.headers[EDITOR_HEADER] === 'claude';
    send(response, 200, await route(await readJson(request), byClaude));
  }

  // Set while one of Claude's edits is applied; edits run one at a time.
  let changed: string[] | undefined;
  const marked =
    (byClaude: boolean, change: (project: Project) => Project) =>
    (project: Project): Project => {
      const next = change(project);
      if (byClaude) changed = changedIds(project.timeline.tracks, next.timeline.tracks);
      return next;
    };

  // Every edit, whoever makes it, goes through the timeline commands.
  const routes = new Map<string, (body: unknown, byClaude: boolean) => Promise<unknown>>([
    [
      FRAMES_PATH,
      (body) => contactSheet(parse(framesInput, body), store.current, library, exporter),
    ],
    [
      ADD_TEXT_PATH,
      async (body, byClaude) => {
        const item = { id: randomUUID(), ...parse(addTextInput, body) };
        // Adding text cannot clash with other edits, so it applies to the latest revision.
        const add = (project: Project) =>
          applyEdits(project, {
            baseRevision: project.timeline.revision,
            commands: [{ type: 'add', track: 'text', item }],
          });
        const timeline = await store.apply(marked(byClaude, add));
        return { item, revision: timeline.revision } satisfies AddTextResult;
      },
    ],
    [
      EDITS_PATH,
      async (body, byClaude) => {
        const batch = parse(editBatchSchema, body);
        library.assertKnown(batch.commands);
        const timeline = await store.apply(marked(byClaude, (p) => applyEdits(p, batch)));
        for (const command of batch.commands) {
          if (command.type !== 'add' || command.track !== 'video') continue;
          if (command.item.cutout) library.startCutout(command.item.mediaId);
        }
        return { timeline };
      },
    ],
    [
      SETTINGS_PATH,
      async (body) => {
        const { baseRevision, aspect } = parse(settingsInput, body);
        const change = (project: Project) => setAspect(project, baseRevision, aspect);
        return { timeline: await store.apply(change) };
      },
    ],
    [
      EXPORT_PATH,
      async (body) => {
        parse(exportInput, body);
        return exporter.start(store.current);
      },
    ],
    [
      ORDER_PATH,
      async (body) => {
        await library.reorder(parse(orderInput, body).ids);
        return {};
      },
    ],
    [
      REDO_PATH,
      async (body) => {
        const { baseRevision } = parse(undoInput, body);
        return { timeline: await store.apply((project) => redo(project, baseRevision)) };
      },
    ],
    [
      UNDO_PATH,
      async (body, byClaude) => {
        const { baseRevision } = parse(undoInput, body);
        return { timeline: await store.apply(marked(byClaude, (p) => undo(p, baseRevision))) };
      },
    ],
  ]);

  const sockets = new WebSocketServer({
    server: http,
    path: WS_PATH,
    maxPayload: 1024,
    verifyClient: ({ req }: { req: IncomingMessage }) => isTrusted(req),
  });
  const snapshot = (timeline: Timeline, ids?: string[]): string =>
    JSON.stringify({
      type: 'timeline',
      timeline,
      ...(ids && { changed: ids }),
    } satisfies ServerMessage);
  const mediaList = (items: MediaItem[]): string =>
    JSON.stringify({ type: 'media', items } satisfies ServerMessage);
  sockets.on('connection', (socket) => {
    socket.on('error', (error) => console.error(error));
    socket.send(mediaList(library.list));
    socket.send(snapshot(store.current));
  });
  const broadcast = (message: string): void => {
    for (const socket of sockets.clients) {
      if (socket.readyState === WebSocket.OPEN) socket.send(message);
    }
  };
  const unwatchMedia = library.subscribe((items) => broadcast(mediaList(items)));
  const unsubscribe = store.subscribe((timeline) => {
    broadcast(snapshot(timeline, changed));
    changed = undefined;
  });

  // ws re-emits the HTTP server's errors, such as the port being taken.
  await new Promise<void>((resolve, reject) => {
    sockets.once('error', reject);
    http.listen(options.port, SERVER_HOST, () => {
      sockets.off('error', reject);
      resolve();
    });
  });
  port = (http.address() as AddressInfo).port;

  return {
    url: `http://${SERVER_HOST}:${port}`,
    close: async () => {
      await exporter.close();
      await library.close();
      unsubscribe();
      unwatchMedia();
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      await new Promise<void>((resolve, reject) =>
        http.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

const TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.mkv': 'video/x-matroska',
};
const contentType = (path: string): string =>
  TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, result.error.message);
  return result.data;
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}
