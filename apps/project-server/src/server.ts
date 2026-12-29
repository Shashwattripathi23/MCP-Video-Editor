import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  ADD_TEXT_PATH,
  addTextInput,
  SERVER_HOST,
  WS_PATH,
  type AddTextResult,
  type ServerMessage,
} from '@video-editor/protocol';
import { addText, type Timeline } from '@video-editor/timeline';
import { WebSocket, WebSocketServer } from 'ws';
import { ProjectStore } from './store.js';

const MAX_BODY_BYTES = 64 * 1024;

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
  let port = options.port;

  // Any web page can reach 127.0.0.1, so check Host (DNS rebinding) and Origin (cross-site).
  const isTrusted = (request: IncomingMessage): boolean => {
    const { host, origin } = request.headers;
    if (host !== `${SERVER_HOST}:${port}` && host !== `localhost:${port}`) return false;
    return origin === undefined || options.allowedOrigins.includes(origin);
  };

  const http = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (error instanceof HttpError) return send(response, error.status, { error: error.message });
      console.error(error);
      send(response, 500, { error: 'The edit could not be saved' });
    });
  });

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!isTrusted(request)) throw new HttpError(403, 'Forbidden');
    if (request.method !== 'POST' || request.url !== ADD_TEXT_PATH) {
      throw new HttpError(404, 'Not found');
    }
    if (!request.headers['content-type']?.startsWith('application/json')) {
      throw new HttpError(415, 'Expected application/json');
    }
    const input = addTextInput.safeParse(await readJson(request));
    if (!input.success) throw new HttpError(400, input.error.message);

    const item = { id: randomUUID(), ...input.data };
    const timeline = await store.apply((current) => addText(current, item));
    send(response, 200, { item, revision: timeline.revision } satisfies AddTextResult);
  }

  const sockets = new WebSocketServer({
    server: http,
    path: WS_PATH,
    maxPayload: 1024,
    verifyClient: ({ req }: { req: IncomingMessage }) => isTrusted(req),
  });
  const snapshot = (timeline: Timeline): string =>
    JSON.stringify({ type: 'timeline', timeline } satisfies ServerMessage);
  sockets.on('connection', (socket) => {
    socket.on('error', (error) => console.error(error));
    socket.send(snapshot(store.current));
  });
  const unsubscribe = store.subscribe((timeline) => {
    const message = snapshot(timeline);
    for (const socket of sockets.clients) {
      if (socket.readyState === WebSocket.OPEN) socket.send(message);
    }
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
      unsubscribe();
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      await new Promise<void>((resolve, reject) =>
        http.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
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
