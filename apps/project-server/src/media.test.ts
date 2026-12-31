import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { findTool } from '@video-editor/media';
import { EDITS_PATH, MEDIA_PATH, ORDER_PATH, type MediaItem } from '@video-editor/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseRange } from './serveFile.js';
import { startProjectServer, type ProjectServer } from './server.js';

const run = promisify(execFile);
const ffmpeg = findTool('ffmpeg');
const hasFfmpeg = await run(ffmpeg, ['-version']).then(
  () => true,
  () => false,
);

describe('parseRange', () => {
  it('handles open, closed and suffix ranges', () => {
    expect(parseRange('bytes=0-', 10)).toEqual([0, 9]);
    expect(parseRange('bytes=2-4', 10)).toEqual([2, 4]);
    expect(parseRange('bytes=-3', 10)).toEqual([7, 9]);
    expect(parseRange('bytes=10-', 10)).toBeNull();
    expect(parseRange('items=0-1', 10)).toBeNull();
  });
});

describe.skipIf(!hasFfmpeg)('media import', () => {
  let dir: string;
  let server: ProjectServer;
  const start = () =>
    startProjectServer({ projectFile: join(dir, 'p.json'), port: 0, allowedOrigins: [] });

  const upload = async (name: string, body: Uint8Array<ArrayBuffer>) =>
    fetch(`${server.url}${MEDIA_PATH}?name=${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body,
    });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'video-editor-media-'));
    server = await start();
    await run(ffmpeg, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=1280x720:rate=25:duration=2',
      join(dir, 'clip.mp4'),
    ]);
  }, 30_000);

  afterAll(async () => {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('makes a preview copy that serves ranges, can be edited and survives a restart', async () => {
    const response = await upload('clip.mp4', await readFile(join(dir, 'clip.mp4')));
    expect(response.status).toBe(201);
    const media = (await response.json()) as MediaItem;
    expect(media).toMatchObject({ name: 'clip.mp4', kind: 'video', durationInFrames: 60 });
    expect(media).toMatchObject({ role: 'clip', number: 1 });

    // The stored original is what was uploaded, byte for byte.
    const original = await fetch(`${server.url}${MEDIA_PATH}/${media.id}/original`);
    const uploaded = await readFile(join(dir, 'clip.mp4'));
    expect(Buffer.from(await original.arrayBuffer()).equals(uploaded)).toBe(true);

    const item = {
      id: 'c',
      mediaId: media.id,
      startFrame: 0,
      sourceIn: 0,
      sourceOut: 60,
      sourceDurationInFrames: 60,
    };
    const add = (track: string, changes: object = {}) =>
      fetch(server.url + EDITS_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          baseRevision: 0,
          commands: [{ type: 'add', track, item: { ...item, ...changes } }],
        }),
      });
    expect((await add('music')).status).toBe(422);
    expect((await add('video', { mediaId: 'nope' })).status).toBe(422);
    expect((await add('video', { sourceDurationInFrames: 900 })).status).toBe(422);
    expect((await add('video')).status).toBe(200);

    await server.close();
    server = await start();
    const partial = await fetch(`${server.url}${MEDIA_PATH}/${media.id}/proxy`, {
      headers: { range: 'bytes=0-99' },
    });
    expect(partial.status).toBe(206);
    expect((await partial.arrayBuffer()).byteLength).toBe(100);
    expect((await fetch(`${server.url}${MEDIA_PATH}/${media.id}/thumb`)).status).toBe(200);
  }, 60_000);

  it('numbers clips in order and keeps the reference apart', async () => {
    const bytes = await readFile(join(dir, 'clip.mp4'));
    const second = (await (await upload('two.mp4', bytes)).json()) as MediaItem;
    const reference = (await (await upload('ref.mp4&role=reference', bytes)).json()) as MediaItem;
    expect(second).toMatchObject({ role: 'clip', number: 2 });
    expect(reference).toMatchObject({ role: 'reference' });
    expect(reference.number).toBeUndefined();

    const item = {
      id: 'r',
      mediaId: reference.id,
      startFrame: 100,
      sourceIn: 0,
      sourceOut: 60,
      sourceDurationInFrames: 60,
    };
    const response = await fetch(server.url + EDITS_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseRevision: 1, commands: [{ type: 'add', track: 'video', item }] }),
    });
    expect(response.status).toBe(422);
  }, 60_000);

  it('renumbers clips when they are rearranged', async () => {
    const list = async () =>
      JSON.parse(await readFile(join(dir, 'p.media', 'index.json'), 'utf8')) as MediaItem[];
    const clips = async () =>
      (await list()).filter((item) => item.role === 'clip').map((i) => [i.name, i.number]);
    const ids = (await list()).filter((item) => item.role === 'clip').map((item) => item.id);
    const order = (next: string[]) =>
      fetch(`${server.url}${ORDER_PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: next }),
      });

    expect((await order(ids.slice(1))).status).toBe(422);
    expect((await order([...ids].reverse())).status).toBe(200);
    expect(await clips()).toEqual([
      ['two.mp4', 1],
      ['clip.mp4', 2],
    ]);
    expect((await order(ids)).status).toBe(200);
  });

  it('deletes a file with its clips, and undo does not bring them back', async () => {
    const current = async () =>
      JSON.parse(await readFile(join(dir, 'p.json'), 'utf8')) as {
        timeline: { revision: number; tracks: { video: { mediaId: string }[] } };
        undoStack: { video: unknown[] }[];
      };
    const id = (await current()).timeline.tracks.video[0]?.mediaId ?? '';
    const remove = (headers: Record<string, string> = {}) =>
      fetch(`${server.url}${MEDIA_PATH}/${id}`, { method: 'DELETE', headers });

    expect((await remove({ origin: 'https://evil.example' })).status).toBe(403);
    expect((await remove()).status).toBe(200);
    const after = await current();
    expect(after.timeline.tracks.video).toEqual([]);
    expect(after.undoStack.every((tracks) => tracks.video.length === 0)).toBe(true);
    expect((await fetch(`${server.url}${MEDIA_PATH}/${id}/original`)).status).toBe(404);
    await expect(stat(join(dir, 'p.media', id))).rejects.toThrow('ENOENT');
    expect((await remove()).status).toBe(404);
    // The clip that was Clip 2 moves up.
    const left = JSON.parse(
      await readFile(join(dir, 'p.media', 'index.json'), 'utf8'),
    ) as MediaItem[];
    expect(left.filter((i) => i.role === 'clip').map((i) => [i.name, i.number])).toEqual([
      ['two.mp4', 1],
    ]);
  });

  it('refuses a file that is not media', async () => {
    const response = await upload('notes.mp4', new TextEncoder().encode('hello'));
    expect(response.status).toBe(422);
  });
});
