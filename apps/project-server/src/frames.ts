import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { frameSheet, pictureSheet } from '@video-editor/media';
import type { FramesInput, FramesResult } from '@video-editor/protocol';
import { reelDuration } from '@video-editor/render';
import { EditError, type Timeline } from '@video-editor/timeline';
import type { Exporter } from './exporter.js';
import type { MediaLibrary } from './library.js';

const DEFAULT_COUNT = 12;

/** Frames spread evenly through a length, taken from the middle of each share. */
export const spread = (length: number, count: number = DEFAULT_COUNT): number[] => [
  ...new Set(Array.from({ length: count }, (_, i) => Math.floor(((i + 0.5) / count) * length))),
];

/** Stills of one imported file, or of the edited timeline, as a single contact sheet. */
export async function contactSheet(
  { mediaId, frames }: FramesInput,
  timeline: Timeline,
  library: MediaLibrary,
  exporter: Exporter,
): Promise<FramesResult> {
  const media = library.list.find((item) => item.id === mediaId);
  if (mediaId && (!media || media.kind === 'audio')) {
    throw new EditError('invalid_edit', `No video or photo with id ${mediaId}`);
  }
  const length = media ? media.durationInFrames : reelDuration(timeline);
  const wanted =
    media?.kind === 'image'
      ? [0]
      : [...new Set((frames ?? spread(length)).map((f) => Math.min(f, length - 1)))].sort(
          (a, b) => a - b,
        );

  const dir = await mkdtemp(join(tmpdir(), 'video-editor-frames-'));
  try {
    const sheet = join(dir, 'sheet.jpg');
    if (media) {
      const source = library.pathOf(media.id, 'proxy');
      if (!source) throw new EditError('invalid_edit', `The file of ${media.name} is missing`);
      await frameSheet(source, wanted, sheet);
    } else {
      await exporter.stills(timeline, wanted, dir);
      await pictureSheet(join(dir, 'still%d.jpeg'), wanted.length, sheet);
    }
    return { image: (await readFile(sheet)).toString('base64'), frames: wanted };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
