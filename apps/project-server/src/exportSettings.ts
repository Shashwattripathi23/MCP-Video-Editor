import type { Probe } from '@video-editor/media';
import { CANVAS } from '@video-editor/render';
import type { Aspect } from '@video-editor/timeline';

/** 1080p, 1440p and 4K. These keep every shape at whole, even pixel sizes. */
const SCALES = [1, 4 / 3, 2] as const;

/**
 * Picks an output large and fast enough for the best source, so that no detail or motion is
 * thrown away: never below 1080p, at most 4K and 60 fps.
 */
export function exportSettings(
  aspect: Aspect,
  sources: (Pick<Probe, 'width' | 'height' | 'fps'> & { zoom?: number })[],
  timelineFps: number,
): { scale: number; fpsFactor: number; width: number; height: number; fps: number } {
  const canvas = CANVAS[aspect];
  // Source pixels per canvas pixel once the video is cropped to fill the frame.
  const density = Math.max(
    1,
    ...sources.map(({ width, height, zoom = 1 }) =>
      width && height
        ? Math.min(width / canvas.width, height / canvas.height) / Math.max(1, zoom)
        : 1,
    ),
  );
  const scale = SCALES.find((candidate) => candidate >= density - 0.01) ?? 2;
  const fastest = Math.max(0, ...sources.map((source) => source.fps ?? 0));
  const fpsFactor = fastest > timelineFps * 1.5 ? 2 : 1;
  return {
    scale,
    fpsFactor,
    width: Math.round(canvas.width * scale),
    height: Math.round(canvas.height * scale),
    fps: timelineFps * fpsFactor,
  };
}
