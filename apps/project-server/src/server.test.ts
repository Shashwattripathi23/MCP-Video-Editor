import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ADD_TEXT_PATH,
  EDITS_PATH,
  serverMessage,
  type ServerMessage,
  UNDO_PATH,
  WS_PATH,
} from '@video-editor/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { startProjectServer, type ProjectServer } from './server.js';

const ORIGIN = 'http://127.0.0.1:5173';
let dir: string;
let file: string;
let server: ProjectServer;

const start = () => startProjectServer({ projectFile: file, port: 0, allowedOrigins: [ORIGIN] });

const post = (body: unknown, headers: Record<string, string> = {}, path = ADD_TEXT_PATH) =>
  fetch(server.url + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

function connect(origin = ORIGIN) {
  const socket = new WebSocket(server.url.replace('http', 'ws') + WS_PATH, { origin });
  const next = () =>
    new Promise<Extract<ServerMessage, { type: 'timeline' }>>((resolve, reject) => {
      const listen = (data: unknown) => {
        const message = serverMessage.parse(JSON.parse(String(data)));
        if (message.type !== 'timeline') return;
        socket.off('message', listen);
        resolve(message);
      };
      socket.on('message', listen);
      socket.once('error', reject);
    });
  return { socket, next };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'video-editor-'));
  file = join(dir, 'project.json');
  server = await start();
});

afterEach(async () => {
  await server.close();
  await rm(dir, { recursive: true, force: true });
});

describe('project server', () => {
  it('pushes a snapshot on connect and after add_text', async () => {
    const { socket, next } = connect();
    expect((await next()).timeline.tracks.text).toEqual([]);
    const update = next();
    expect((await post({ text: 'Hello' })).status).toBe(200);
    expect((await update).timeline.tracks.text).toMatchObject([
      { text: 'Hello', startFrame: 0, durationInFrames: 90 },
    ]);
    socket.close();
  });

  it('keeps every concurrent edit and survives a restart', async () => {
    await Promise.all(Array.from({ length: 10 }, (_, i) => post({ text: `t${i}` })));
    await server.close();
    server = await start();
    const saved = JSON.parse(await readFile(file, 'utf8')) as { timeline: { revision: number } };
    expect(saved.timeline.revision).toBe(10);
    const { socket, next } = connect();
    expect((await next()).timeline.tracks.text).toHaveLength(10);
    socket.close();
  });

  it('applies edit batches and undo, even after a restart', async () => {
    const item = { id: 't', text: 'A', startFrame: 0, durationInFrames: 30 };
    const edit = (baseRevision: number, commands: object[]) =>
      post({ baseRevision, commands }, {}, EDITS_PATH);

    expect((await edit(0, [{ type: 'add', track: 'text', item }])).status).toBe(200);
    expect((await edit(0, [{ type: 'delete', id: 't' }])).status).toBe(409);
    expect((await edit(1, [{ type: 'delete', id: 'nope' }])).status).toBe(422);
    expect((await edit(1, [{ type: 'move', id: 't', startFrame: 60 }])).status).toBe(200);

    await server.close();
    server = await start();
    const undone = await post({ baseRevision: 2 }, {}, UNDO_PATH);
    expect(await undone.json()).toMatchObject({
      timeline: { revision: 3, tracks: { text: [{ id: 't', startFrame: 0 }] } },
    });
  });

  it('rejects bad input', async () => {
    expect((await post({ text: '' })).status).toBe(400);
    expect((await post({ text: 'a', startFrame: 1.5 })).status).toBe(400);
    expect((await post('not json')).status).toBe(400);
    expect((await post({ text: 'a' }, { 'content-type': 'text/plain' })).status).toBe(415);
  });

  it('rejects other websites and rebound host names', async () => {
    expect((await post({ text: 'a' }, { origin: 'https://evil.example' })).status).toBe(403);
    await expect(connect('https://evil.example').next()).rejects.toThrow('401');

    const status = await new Promise<number | undefined>((resolve, reject) => {
      request(server.url + ADD_TEXT_PATH, { method: 'POST', headers: { host: 'evil.example' } })
        .on('response', (response) => resolve(response.statusCode))
        .on('error', reject)
        .end();
    });
    expect(status).toBe(403);
  });

  it('refuses to start over a corrupt project file', async () => {
    const corrupt = join(dir, 'corrupt.json');
    await writeFile(corrupt, '{');
    await expect(
      startProjectServer({ projectFile: corrupt, port: 0, allowedOrigins: [] }),
    ).rejects.toThrow();
    expect(await readFile(corrupt, 'utf8')).toBe('{');
  });
});
