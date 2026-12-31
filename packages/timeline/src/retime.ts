import type { Clip, Timeline } from './schema.js';

/**
 * The same edit at a whole multiple of the frame rate: every cut stays at the same moment.
 * Used to export high frame rate footage without dropping frames.
 */
export function retime(timeline: Timeline, factor: number): Timeline {
  if (!Number.isInteger(factor) || factor < 1) {
    throw new RangeError(`factor must be a whole number of at least 1, got ${factor}`);
  }
  const clip = (item: Clip): Clip => ({
    ...item,
    startFrame: item.startFrame * factor,
    sourceIn: item.sourceIn * factor,
    sourceOut: item.sourceOut * factor,
    sourceDurationInFrames: item.sourceDurationInFrames * factor,
  });
  return {
    ...timeline,
    fps: timeline.fps * factor,
    tracks: {
      video: timeline.tracks.video.map(clip),
      music: timeline.tracks.music.map(clip),
      text: timeline.tracks.text.map((item) => ({
        ...item,
        startFrame: item.startFrame * factor,
        durationInFrames: item.durationInFrames * factor,
      })),
    },
  };
}
