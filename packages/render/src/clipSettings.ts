import type { Clip } from '@video-editor/timeline';
import { interpolate } from 'remotion';

/** The clip's loudness at a frame counted from its start, with its fades applied. */
export function volumeAt(clip: Clip, frame: number, fps: number): number {
  const length = clip.sourceOut - clip.sourceIn;
  const ramp = (from: number, seconds: number) =>
    seconds
      ? interpolate(from, [0, seconds * fps], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;
  return (
    (clip.volume ?? 1) * ramp(frame, clip.fadeIn ?? 0) * ramp(length - frame, clip.fadeOut ?? 0)
  );
}

/**
 * Which part of a cropped video stays in view. The focus is given as seen on screen, so it is
 * translated into the video's own axes when the clip is turned.
 */
export function objectPosition({ focus, transform }: Clip): string {
  const { x = 50, y = 50 } = focus ?? {};
  const turns = (((Math.round((transform?.rotation ?? 0) / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  const [across, down] = (
    [
      [x, y],
      [y, 100 - x],
      [100 - x, 100 - y],
      [100 - y, x],
    ] as const
  )[turns];
  return `${across}% ${down}%`;
}
