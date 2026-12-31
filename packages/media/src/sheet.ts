import { runTool, LOCAL_ONLY } from './ffmpeg.js';

const COLUMNS = 4;
const CELL_WIDTH = 270;

/** Scales each picture to a cell and lays them out in reading order, four to a row. */
const grid = (count: number): string =>
  `scale=${CELL_WIDTH}:-2,tile=${Math.min(COLUMNS, count)}x${Math.ceil(count / COLUMNS)}:` +
  'padding=4:color=white';

/**
 * One JPEG showing several frames of a video, so that Claude sees many moments for the price of
 * one picture. Frame numbers must be in ascending order.
 */
export async function frameSheet(source: string, frames: number[], target: string): Promise<void> {
  const chosen = frames.map((frame) => `eq(n\\,${frame})`).join('+');
  await runTool('ffmpeg', [
    ...['-v', 'error', '-y', ...LOCAL_ONLY, '-i', source],
    ...['-vf', `select=${chosen},${grid(frames.length)}`, '-fps_mode', 'vfr'],
    ...['-frames:v', '1', '-q:v', '4', target],
  ]);
}

/** The same layout from separate pictures named by a pattern such as still%d.jpg, from 0. */
export async function pictureSheet(pattern: string, count: number, target: string): Promise<void> {
  await runTool('ffmpeg', [
    ...['-v', 'error', '-y', ...LOCAL_ONLY, '-i', pattern],
    ...['-vf', grid(count), '-frames:v', '1', '-q:v', '4', target],
  ]);
}
