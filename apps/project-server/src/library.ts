import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import {
  detectAccents,
  makeAudioProxy,
  makeThumbnail,
  makeVideoProxy,
  makeCutout,
  MediaError,
  probe,
  probeImage,
} from '@video-editor/media';
import { mediaItemSchema, type MediaItem } from '@video-editor/protocol';
import { EditError, type Command } from '@video-editor/timeline';
import { z } from 'zod';

export type MediaFile = 'proxy' | 'thumb' | 'original' | 'cutout';

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
/** A photo has no length of its own; an hour leaves room to stretch it either way. */
const IMAGE_SECONDS = 60 * 60;

/** Raise this to have preview copies rebuilt from the originals with new settings. */
const PREVIEW_VERSION = 2;

/** Files saved before clips had roles and numbers are upgraded when opened. */
const storedSchema = z.array(
  mediaItemSchema.partial({ role: true }).extend({ preview: z.number().int().default(1) }),
);
type Stored = MediaItem & { preview: number };

/** Imported files, kept beside the project: originals for export, small copies for preview. */
export class MediaLibrary {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<(items: MediaItem[]) => void>();

  /** Cut-outs take minutes, so they queue apart from imports. */
  private matting: Promise<unknown> = Promise.resolve();
  private readonly closing = new AbortController();
  /** Built-in sounds being or already imported, so that two clicks give one copy. */
  private readonly sounds = new Map<string, Promise<MediaItem>>();

  private constructor(
    private readonly dir: string,
    private readonly fps: number,
    private items: Stored[],
  ) {}

  static async open(dir: string, fps: number): Promise<MediaLibrary> {
    let raw = '[]';
    try {
      raw = await readFile(join(dir, 'index.json'), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const items = storedSchema.parse(JSON.parse(raw)).map((item): Stored => {
      const role = item.role ?? (item.kind === 'audio' ? 'music' : 'clip');
      const stored = { ...item, role };
      // A cut-out that did not finish last time is started again on request.
      if (stored.cutout !== 1) delete stored.cutout;
      return stored;
    });
    const library = new MediaLibrary(dir, fps, renumber(items));
    library.rebuildPreviews();
    library.findMissingAccents();
    return library;
  }

  has(id: string): boolean {
    return this.items.some((item) => item.id === id);
  }

  /** Deletes the imported copies. The file the user picked, wherever it is, is not touched. */
  remove(id: string): Promise<void> {
    const result = this.queue.then(async () => {
      await this.save(this.items.filter((item) => item.id !== id));
      // Windows keeps a file locked while it is still being streamed, so retry.
      await rm(join(this.dir, id), {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 200,
      }).catch((error: unknown) => console.error(`Could not delete the files of ${id}:`, error));
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** Puts the clips in the given order, which renumbers them. Other files stay put. */
  reorder(ids: string[]): Promise<void> {
    const result = this.queue.then(async () => {
      const clips = new Map(
        this.items.filter((item) => item.role === 'clip').map((item) => [item.id, item]),
      );
      const ordered = ids.flatMap((id) => clips.get(id) ?? []);
      if (
        ids.length !== clips.size ||
        new Set(ids).size !== clips.size ||
        ordered.length !== clips.size
      ) {
        throw new EditError('invalid_edit', 'The new order must list every clip exactly once');
      }
      await this.save([...ordered, ...this.items.filter((item) => item.role !== 'clip')]);
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** Resolves once imports and preview rebuilds queued so far are finished. */
  async idle(): Promise<void> {
    await this.queue;
  }

  get list(): MediaItem[] {
    return this.items;
  }

  subscribe(listener: (items: MediaItem[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The path of a stored file, or undefined for an unknown id. */
  pathOf(id: string, file: MediaFile): string | undefined {
    const item = this.items.find((candidate) => candidate.id === id);
    if (!item || (file === 'thumb' && item.kind === 'audio')) return undefined;
    const folder = join(this.dir, id);
    if (file === 'thumb') return join(folder, 'thumb.jpg');
    if (file === 'cutout') return item.cutout === 1 ? join(folder, 'cutout.webm') : undefined;
    // The browser shows a photo as it is, so it needs no preview copy.
    if (file === 'original' || (file === 'proxy' && item.kind === 'image')) {
      const name = readdirSync(folder).find((entry) => entry.startsWith('original'));
      return name && join(folder, name);
    }
    if (item.kind === 'audio') return join(folder, 'proxy.m4a');
    const current = join(folder, previewName(item.preview));
    return existsSync(current) ? current : join(folder, previewName(1));
  }

  /**
   * Imports run one at a time, so several large files do not compete for the processor.
   * The original is stored byte for byte and never rewritten; previews are separate files.
   */
  import(name: string, content: Readable, as?: 'reference' | 'sound'): Promise<MediaItem> {
    const id = randomUUID();
    const folder = join(this.dir, id);
    const extension = /^\.[a-z0-9]{1,5}$/i.exec(extname(name))?.[0] ?? '';
    const source = join(folder, `original${extension.toLowerCase()}`);
    const saved = mkdir(folder, { recursive: true }).then(() =>
      pipeline(content, createWriteStream(source)),
    );

    const result = Promise.all([saved, this.queue]).then(async () => {
      const picture = IMAGE_EXTENSIONS.includes(extension.toLowerCase());
      const { kind, durationSeconds } = picture
        ? await probeImage(source).then(() => ({
            kind: 'image' as const,
            durationSeconds: IMAGE_SECONDS,
          }))
        : await probe(source);
      if (as === 'reference' && kind !== 'video') {
        throw new MediaError('The reference must be a video');
      }
      if (as === 'sound' && kind !== 'audio') throw new MediaError('A sound effect must be audio');
      if (kind === 'image') {
        await makeThumbnail(source, join(folder, 'thumb.jpg'));
      } else if (kind === 'video') {
        const proxy = join(folder, previewName(PREVIEW_VERSION));
        await makeVideoProxy(source, proxy, this.fps);
        await makeThumbnail(proxy, join(folder, 'thumb.jpg'));
      } else {
        await makeAudioProxy(source, join(folder, 'proxy.m4a'));
      }
      const role = as ?? (kind === 'audio' ? 'music' : 'clip');
      const accents = role === 'music' ? await this.accentsOf(source) : undefined;
      const item: Stored = {
        id,
        ...accents,
        name: name.slice(0, 200),
        kind,
        role,
        durationInFrames: Math.max(1, Math.floor(durationSeconds * this.fps)),
        preview: PREVIEW_VERSION,
      };
      await this.save([...this.items, item]);
      // Saving gave it its number.
      return this.items.find((saved) => saved.id === id) ?? item;
    });
    this.queue = result.catch(() => rm(folder, { recursive: true, force: true }));
    return result;
  }

  /** Starts cutting the people out of a video, unless that is done or under way. */
  startCutout(id: string): void {
    const item = this.items.find((candidate) => candidate.id === id);
    if (item?.kind !== 'video') throw new EditError('invalid_edit', 'Only videos can be cut out');
    if (item.cutout !== undefined && item.cutout >= 0) return;
    this.progress(id, 0);
    this.matting = this.matting.then(async () => {
      try {
        const source = this.pathOf(id, 'original');
        if (!source) return;
        const { width = 0, height = 0, fps = this.fps, durationSeconds } = await probe(source);
        const temp = join(this.dir, id, 'cutting.webm');
        await makeCutout(
          source,
          temp,
          { width, height, fps, durationSeconds },
          (done) => this.progress(id, Math.floor(done * 100) / 100),
          this.closing.signal,
        );
        await rename(temp, join(this.dir, id, 'cutout.webm'));
        await this.save(this.items.map((i) => (i.id === id ? { ...i, cutout: 1 } : i)));
      } catch (error) {
        if (this.closing.signal.aborted) return;
        console.error(`Could not cut out ${id}:`, error);
        this.progress(id, -1);
      }
    });
  }

  /** Stops any cut-out under way. */
  async close(): Promise<void> {
    this.closing.abort();
    await this.matting;
  }

  /** Tells listeners how far a cut-out is, without writing to disk. */
  private progress(id: string, cutout: number): void {
    if (this.items.find((item) => item.id === id)?.cutout === cutout) return;
    this.items = this.items.map((item) => (item.id === id ? { ...item, cutout } : item));
    for (const listener of this.listeners) listener(this.items);
  }

  /** Markers are a bonus: a file they cannot be found in is still usable. */
  private async accentsOf(source: string) {
    try {
      const { beats, hits, drops } = await detectAccents(source);
      const frames = (times: number[]) => times.map((seconds) => Math.round(seconds * this.fps));
      return { beats: frames(beats), hits: frames(hits), drops: frames(drops) };
    } catch (error) {
      console.error(error);
      return undefined;
    }
  }

  /** For music imported before all of its markers were detected. */
  private findMissingAccents(): void {
    for (const { id, role, drops } of this.items) {
      if (role !== 'music' || drops) continue;
      this.queue = this.queue.then(async () => {
        const source = this.pathOf(id, 'original');
        const found = source && (await this.accentsOf(source));
        if (!found) return;
        await this.save(this.items.map((i) => (i.id === id ? { ...i, ...found } : i)));
      });
    }
  }

  /** Imports a built-in sound effect once; asking again returns the same item. */
  addSound(name: string): Promise<MediaItem> {
    const known = this.sounds.get(name);
    if (known) {
      return known.then((item) => (this.has(item.id) ? item : this.importSound(name)));
    }
    return this.importSound(name);
  }

  private importSound(name: string): Promise<MediaItem> {
    const existing = this.items.find((i) => i.role === 'sound' && i.name === `${name}.mp3`);
    const added = existing
      ? Promise.resolve(existing)
      : this.import(`${name}.mp3`, createReadStream(soundFile(name)), 'sound');
    this.sounds.set(name, added);
    added.catch(() => this.sounds.delete(name));
    return added;
  }

  /** Remakes outdated preview copies in the background; the old ones serve meanwhile. */
  private rebuildPreviews(): void {
    for (const { id, kind, preview } of this.items) {
      if (kind !== 'video' || preview >= PREVIEW_VERSION) continue;
      this.queue = this.queue.then(async () => {
        try {
          const source = this.pathOf(id, 'original');
          if (!source) return;
          const folder = join(this.dir, id);
          const temp = join(folder, 'rebuilding.mp4');
          await makeVideoProxy(source, temp, this.fps);
          await rename(temp, join(folder, previewName(PREVIEW_VERSION)));
          await this.save(
            this.items.map((item) =>
              item.id === id ? { ...item, preview: PREVIEW_VERSION } : item,
            ),
          );
        } catch (error) {
          console.error(`Could not rebuild the preview of ${id}:`, error);
        }
      });
    }
  }

  /** Clips may only be added for imported files of the right kind and length. */
  assertKnown(commands: Command[]): void {
    for (const command of commands) {
      if (command.type !== 'add' || command.track === 'text') continue;
      const media = this.items.find((item) => item.id === command.item.mediaId);
      const kind = command.track === 'video' ? 'video' : 'audio';
      const fits = command.track === 'video' ? media?.kind !== 'audio' : media?.kind === 'audio';
      const still = media?.kind === 'image';
      if (!media || !fits || media.role === 'reference' || Boolean(command.item.still) !== still) {
        throw new EditError('invalid_edit', `No ${kind} file with id ${command.item.mediaId}`);
      }
      const length = Math.floor(media.durationInFrames / (command.item.speed ?? 1));
      if (command.item.sourceDurationInFrames !== length) {
        throw new EditError('invalid_edit', `${media.name} is ${length} frames long at that speed`);
      }
    }
  }

  private async save(changed: Stored[]): Promise<void> {
    const items = renumber(changed);
    const file = join(this.dir, 'index.json');
    await writeFile(`${file}.tmp`, `${JSON.stringify(items, null, 2)}\n`, 'utf8');
    await rename(`${file}.tmp`, file);
    this.items = items;
    for (const listener of this.listeners) listener(items);
  }
}

/** A bundled effect. Callers pass only names from SOUND_NAMES. */
export const soundFile = (name: string): string =>
  fileURLToPath(new URL(`../../../assets/sounds/${name}.mp3`, import.meta.url));

/** Clips are numbered by their place in the list: 1, 2, 3 with no gaps. */
function renumber(items: Stored[]): Stored[] {
  let number = 0;
  return items.map((item) => (item.role === 'clip' ? { ...item, number: ++number } : item));
}

const previewName = (version: number): string =>
  version === 1 ? 'proxy.mp4' : `preview${version}.mp4`;
