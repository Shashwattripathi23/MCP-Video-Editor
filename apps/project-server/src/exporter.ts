import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probe } from '@video-editor/media';
import { MEDIA_PATH, type ExportStatus } from '@video-editor/protocol';
import { EditError, retime, type Timeline } from '@video-editor/timeline';
import { exportSettings } from './exportSettings.js';
import type { MediaLibrary } from './library.js';

/** Renders one export at a time in the background, from the original files. */
export class Exporter {
  private state: ExportStatus = { state: 'idle' };
  private site: Promise<string> | undefined;
  private running: { done: Promise<void>; cancel: () => void } | undefined;
  private output: string | undefined;

  constructor(
    private readonly dir: string,
    private readonly library: MediaLibrary,
    private readonly serverUrl: () => string,
  ) {}

  get status(): ExportStatus {
    return this.state;
  }

  /** The finished MP4 of the latest export, if there is one. */
  get file(): string | undefined {
    return this.output;
  }

  /** Takes a snapshot of the timeline, so editing can carry on while it renders. */
  start(timeline: Timeline): ExportStatus {
    if (this.state.state === 'rendering') {
      throw new EditError('invalid_edit', 'An export is already running');
    }
    if (!timeline.tracks.video.length && !timeline.tracks.text.length) {
      throw new EditError('invalid_edit', 'The timeline is empty, so there is nothing to export');
    }
    const missing = timeline.tracks.video.some(
      (clip) => clip.cutout && !this.library.pathOf(clip.mediaId, 'cutout'),
    );
    if (missing) {
      throw new EditError('invalid_edit', 'Wait for the person cut-out to finish, then export');
    }
    const cancellation = new AbortController();
    this.state = { state: 'rendering', progress: 0 };
    this.output = undefined;
    const done = this.render(timeline, cancellation.signal).catch((error: unknown) => {
      console.error(error);
      this.state = { state: 'failed', error: (error as Error).message.slice(0, 1000) };
    });
    this.running = { done, cancel: () => cancellation.abort() };
    return this.state;
  }

  async close(): Promise<void> {
    if (this.state.state !== 'rendering') return;
    this.running?.cancel();
    await this.running?.done;
  }

  /** Writes still0.jpeg, still1.jpeg and so on: the timeline at the given frames, small. */
  async stills(timeline: Timeline, frames: number[], dir: string): Promise<void> {
    const { renderStill, selectComposition } = await import('@remotion/renderer');
    const serveUrl = await this.serveUrl();
    const inputProps = this.inputProps(timeline, 'proxy');
    const composition = await selectComposition({ serveUrl, id: 'Reel', inputProps });
    for (const [index, frame] of frames.entries()) {
      await renderStill({
        serveUrl,
        composition,
        inputProps,
        frame: Math.min(frame, composition.durationInFrames - 1),
        output: join(dir, `still${index}.jpeg`),
        imageFormat: 'jpeg',
        scale: 0.25,
        timeoutInMilliseconds: 120_000,
      });
    }
  }

  /** The bundled Remotion page, built once. */
  private async serveUrl(): Promise<string> {
    const { bundle } = await import('@remotion/bundler');
    this.site ??= bundle({
      entryPoint: fileURLToPath(import.meta.resolve('@video-editor/render/entry')),
    });
    return this.site.catch((error: unknown) => {
      this.site = undefined;
      throw error;
    });
  }

  private inputProps(timeline: Timeline, file: 'original' | 'proxy') {
    const url = (mediaId: string, kind: string) =>
      `${this.serverUrl()}${MEDIA_PATH}/${mediaId}/${kind}`;
    const clips = [...timeline.tracks.video, ...timeline.tracks.music];
    return {
      timeline,
      sources: Object.fromEntries(clips.map(({ mediaId }) => [mediaId, url(mediaId, file)])),
      cutouts: Object.fromEntries(
        timeline.tracks.video
          .filter((clip) => clip.cutout && this.library.pathOf(clip.mediaId, 'cutout'))
          .map(({ mediaId }) => [mediaId, url(mediaId, 'cutout')]),
      ),
    };
  }

  private async render(timeline: Timeline, signal: AbortSignal): Promise<void> {
    // Loaded here because they are large, and most sessions never export.
    const { makeCancelSignal, renderMedia, selectComposition } = await import('@remotion/renderer');
    const { cancelSignal, cancel } = makeCancelSignal();
    signal.addEventListener('abort', () => cancel());
    if (signal.aborted) throw new Error('Export cancelled');
    // Photos do not set the output size: one large picture would force every reel to 4K.
    const moving = timeline.tracks.video.filter((clip) => !clip.still);
    const videos = await Promise.all(
      moving.map(async (clip) => {
        const path = this.library.pathOf(clip.mediaId, 'original');
        if (!path) throw new Error(`The original file of ${clip.mediaId} is missing`);
        return { ...(await probe(path)), zoom: clip.transform?.scale ?? 1 };
      }),
    );
    const settings = exportSettings(timeline.aspect, videos, timeline.fps);
    const inputProps = this.inputProps(retime(timeline, settings.fpsFactor), 'original');

    const serveUrl = await this.serveUrl();
    const composition = await selectComposition({ serveUrl, id: 'Reel', inputProps });

    await mkdir(this.dir, { recursive: true });
    const name = `reel-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.mp4`;
    const file = join(this.dir, name);
    const temp = join(this.dir, `rendering-${name}`);
    try {
      await renderMedia({
        serveUrl,
        composition,
        inputProps,
        outputLocation: temp,
        scale: settings.scale,
        codec: 'h264',
        // Visually lossless: lossless frames into a high quality encode.
        imageFormat: 'png',
        crf: 16,
        x264Preset: 'slow',
        pixelFormat: 'yuv420p',
        colorSpace: 'bt709',
        audioCodec: 'aac',
        audioBitrate: '320k',
        timeoutInMilliseconds: 120_000,
        cancelSignal,
        onProgress: ({ progress }) => {
          this.state = { state: 'rendering', progress };
        },
      });
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
    this.output = file;
    this.state = {
      state: 'done',
      file,
      width: settings.width,
      height: settings.height,
      fps: settings.fps,
      sizeBytes: (await stat(file)).size,
    };
  }
}
