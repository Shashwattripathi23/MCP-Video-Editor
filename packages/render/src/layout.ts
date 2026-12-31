import { endOf, type Aspect, type Timeline } from '@video-editor/timeline';

/** Design size of each shape. Layout is measured against these. */
export const CANVAS: Record<Aspect, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
};

/** The video ends with its last picture or text; music does not extend it. */
export function reelDuration({ tracks, fps }: Timeline): number {
  const end = Math.max(0, ...tracks.video.map(endOf), ...tracks.text.map(endOf));
  return end || fps;
}
