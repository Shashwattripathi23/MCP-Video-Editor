import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { findTool, probe } from '@video-editor/media';
import {
  EDITS_PATH,
  EXPORT_PATH,
  exportStatus,
  MEDIA_PATH,
  type ExportStatus,
  type MediaItem,
} from '@video-editor/protocol';
import { describe, expect, it } from 'vitest';
import { startProjectServer } from './server.js';

const run = promisify(execFile);

/** Waits for the running export and returns the file it made. */
async function finished(url: string): Promise<string> {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    // A request can be dropped while the first render is being prepared.
    const status = await fetch(url + EXPORT_PATH)
      .then(async (response) => exportStatus.parse(await response.json()))
      .catch(() => null);
    if (status?.state === 'done') return status.file;
    if (status?.state === 'failed') throw new Error(status.error);
  }
}

/** The colour of one pixel of a video. */
async function rgb(file: string, seconds: number, x: number, y: number) {
  const { stdout } = await run(
    findTool('ffmpeg'),
    [
      ...['-v', 'error', '-ss', String(seconds), '-i', file],
      ...['-vf', `crop=2:2:${x}:${y},scale=1:1`, '-frames:v', '1'],
      ...['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    ],
    { encoding: 'buffer' },
  );
  const [r = 0, g = 0, b = 0] = stdout;
  return [r, g, b] as const;
}

/** Renders for real, which takes a while and needs a headless browser, so it is opt-in. */
describe.runIf(process.env.VIDEO_EDITOR_RENDER_TEST)('export', () => {
  it('applies speed, looks and flashes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'video-editor-effects-'));
    const clip = join(dir, 'clip.mp4');
    // One second of red, then one of blue, so that the colour shows which moment is playing.
    await run(findTool('ffmpeg'), [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:size=1080x1920:rate=30:duration=1'],
      ...['-f', 'lavfi', '-i', 'color=c=blue:size=1080x1920:rate=30:duration=1'],
      ...['-filter_complex', 'concat=n=2', '-pix_fmt', 'yuv420p', clip],
    ]);
    const server = await startProjectServer({
      projectFile: join(dir, 'p.json'),
      port: 0,
      allowedOrigins: [],
    });
    try {
      const post = (path: string, type: string, body: string | Uint8Array<ArrayBuffer>) =>
        fetch(server.url + path, { method: 'POST', headers: { 'content-type': type }, body });
      const media = (await (
        await post(`${MEDIA_PATH}?name=c.mp4`, 'application/octet-stream', await readFile(clip))
      ).json()) as MediaItem;
      const add = (id: string, startFrame: number, extra: object) => ({
        type: 'add',
        track: 'video',
        item: { id, mediaId: media.id, startFrame, sourceIn: 0, ...extra },
      });
      // Half speed for 2 s shows red for all of it; double speed for 1 s reaches blue half way.
      const commands = [
        add('slow', 0, { sourceOut: 60, sourceDurationInFrames: 120, speed: 0.5 }),
        add('fast', 60, {
          sourceOut: 30,
          sourceDurationInFrames: 30,
          speed: 2,
          effects: ['flash'],
        }),
        add('grey', 90, { sourceOut: 30, sourceDurationInFrames: 60, look: 'black and white' }),
      ];
      const batch = JSON.stringify({ baseRevision: 0, commands });
      expect((await post(EDITS_PATH, 'application/json', batch)).status).toBe(200);
      expect((await post(EXPORT_PATH, 'application/json', '{}')).status).toBe(200);
      const file = await finished(server.url);

      const colorAt = async (seconds: number) => {
        const [r, g, b] = await rgb(file, seconds, 540, 960);
        if (r > 200 && g > 200 && b > 200) return 'white';
        if (r > 200 && g < 60 && b < 60) return 'red';
        if (b > 200 && r < 60 && g < 60) return 'blue';
        return Math.abs(r - g) < 10 && Math.abs(g - b) < 10 ? 'grey' : `${r},${g},${b}`;
      };
      expect(await colorAt(1.8)).toBe('red');
      expect(await colorAt(2)).toBe('white');
      expect(await colorAt(2.3)).toBe('red');
      expect(await colorAt(2.8)).toBe('blue');
      expect(await colorAt(3.5)).toBe('grey');
    } finally {
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, 600_000);

  it('applies volume, mute and reframing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'video-editor-basics-'));
    const clip = join(dir, 'clip.mp4');
    // A wide picture, red on the left and blue on the right, with a steady tone.
    await run(findTool('ffmpeg'), [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:size=1440x1080:rate=30:duration=3'],
      ...['-f', 'lavfi', '-i', 'color=c=blue:size=1440x1080:rate=30:duration=3'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3'],
      ...['-filter_complex', 'hstack', '-pix_fmt', 'yuv420p', clip],
    ]);
    const server = await startProjectServer({
      projectFile: join(dir, 'p.json'),
      port: 0,
      allowedOrigins: [],
    });
    try {
      const post = (path: string, type: string, body: string | Uint8Array<ArrayBuffer>) =>
        fetch(server.url + path, { method: 'POST', headers: { 'content-type': type }, body });
      const media = (await (
        await post(`${MEDIA_PATH}?name=c.mp4`, 'application/octet-stream', await readFile(clip))
      ).json()) as MediaItem;
      const add = (id: string, startFrame: number, extra: object) => ({
        type: 'add',
        track: 'video',
        item: {
          id,
          mediaId: media.id,
          startFrame,
          sourceIn: 0,
          sourceOut: 30,
          sourceDurationInFrames: media.durationInFrames,
          ...extra,
        },
      });
      const commands = [
        add('left', 0, { focus: { x: 0, y: 50 } }),
        add('muted', 30, { focus: { x: 100, y: 50 }, volume: 0 }),
        // Turned a quarter, the left of the picture is at the top of the screen.
        add('turned', 60, {
          focus: { x: 50, y: 0 },
          transform: { x: 0, y: 0, scale: 1, rotation: 90, opacity: 1 },
        }),
      ];
      const batch = JSON.stringify({ baseRevision: 0, commands });
      expect((await post(EDITS_PATH, 'application/json', batch)).status).toBe(200);
      expect((await post(EXPORT_PATH, 'application/json', '{}')).status).toBe(200);
      const file = await finished(server.url);

      const colorAt = async (seconds: number) => {
        const [r, , b] = await rgb(file, seconds, 540, 960);
        return r > b ? 'red' : 'blue';
      };
      expect(await colorAt(0.5)).toBe('red');
      expect(await colorAt(1.5)).toBe('blue');
      expect(await colorAt(2.5)).toBe('red');
      const loudness = async (from: number) => {
        const { stderr } = await run(findTool('ffmpeg'), [
          ...['-ss', String(from), '-t', '0.6', '-i', file, '-vn'],
          ...['-af', 'volumedetect', '-f', 'null', '-'],
        ]);
        return Number(/mean_volume: (-?[\d.]+)/.exec(stderr)?.[1]);
      };
      expect(await loudness(0.2)).toBeGreaterThan(-30);
      expect(await loudness(1.2)).toBeLessThan(-60);
    } finally {
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, 600_000);

  it('renders to an MP4 with the right length, size, frame rate and sound', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'video-editor-export-'));
    const clip = join(dir, 'clip.mp4');
    await run(findTool('ffmpeg'), [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:size=1080x1920:rate=60:duration=2'],
      ...['-f', 'lavfi', '-i', 'sine=duration=2', '-pix_fmt', 'yuv420p', clip],
    ]);
    const server = await startProjectServer({
      projectFile: join(dir, 'p.json'),
      port: 0,
      allowedOrigins: [],
    });
    try {
      const post = (path: string, type: string, body: string | Uint8Array<ArrayBuffer>) =>
        fetch(server.url + path, { method: 'POST', headers: { 'content-type': type }, body });
      const upload = await post(
        `${MEDIA_PATH}?name=c.mp4`,
        'application/octet-stream',
        await readFile(clip),
      );
      const media = (await upload.json()) as MediaItem;
      const add = (id: string, startFrame: number) => ({
        type: 'add',
        track: 'video',
        item: {
          id,
          mediaId: media.id,
          startFrame,
          sourceIn: 0,
          sourceOut: 30,
          sourceDurationInFrames: media.durationInFrames,
        },
      });
      // A red photo at half size, over the second half of the video.
      const picture = join(dir, 'red.png');
      await run(findTool('ffmpeg'), [
        ...['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:size=1080x1920', '-frames:v', '1'],
        picture,
      ]);
      const photo = (await (
        await post(
          `${MEDIA_PATH}?name=red.png`,
          'application/octet-stream',
          await readFile(picture),
        )
      ).json()) as MediaItem;
      expect(photo).toMatchObject({ kind: 'image', role: 'clip', number: 2 });
      const overlay = {
        type: 'add',
        track: 'video',
        item: {
          id: 'p',
          mediaId: photo.id,
          startFrame: 30,
          sourceIn: 0,
          sourceOut: 30,
          sourceDurationInFrames: photo.durationInFrames,
          layer: 1,
          still: true,
          transform: { x: 0, y: 0, scale: 0.5, rotation: 0, opacity: 1 },
        },
      };
      // A green block of a title near the top, fading in over the first second.
      const style = {
        font: 'Impact',
        color: '#00ff00',
        size: 300,
        x: 0,
        y: -35,
        animation: 'fade',
      };
      const title = {
        type: 'add',
        track: 'text',
        item: { id: 't', text: '███', startFrame: 0, durationInFrames: 30, style },
      };
      const batch = { baseRevision: 0, commands: [add('a', 0), add('b', 30), overlay, title] };
      expect((await post(EDITS_PATH, 'application/json', JSON.stringify(batch))).status).toBe(200);
      expect((await post(EXPORT_PATH, 'application/json', '{}')).status).toBe(200);

      let status: ExportStatus = { state: 'idle' };
      let slowest = 0;
      let dropped = 0;
      let last = '';
      do {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const asked = performance.now();
        try {
          status = exportStatus.parse(await (await fetch(server.url + EXPORT_PATH)).json());
        } catch (error) {
          dropped += 1;
          last = String((error as Error).cause);
        }
        slowest = Math.max(slowest, performance.now() - asked);
      } while (dropped < 30 && (status.state === 'rendering' || status.state === 'idle'));
      console.log({ slowest: Math.round(slowest), dropped, last, status });

      expect(status).toMatchObject({ state: 'done', width: 1080, height: 1920, fps: 60 });
      if (status.state !== 'done') return;
      const result = await probe(status.file);
      expect(result).toMatchObject({ width: 1080, height: 1920, fps: 60, hasAudio: true });
      expect(result.durationSeconds).toBeCloseTo(2, 1);

      const pixel = async (seconds: number, x: number, y: number) => {
        const [r, g, b] = await rgb(status.file, seconds, x, y);
        if (r > 200 && g < 60 && b < 60) return 'red';
        return g > 200 && r < 60 && b < 60 ? 'green' : 'other';
      };
      expect(await pixel(0.5, 540, 960)).toBe('other');
      // 35% above the centre: not yet visible as the fade starts, solid afterwards.
      expect(await pixel(0, 540, 288)).toBe('other');
      expect(await pixel(0.8, 540, 288)).toBe('green');
      expect(await pixel(1.5, 540, 960)).toBe('red');
      expect(await pixel(1.5, 100, 100)).toBe('other');
    } finally {
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, 600_000);
});
