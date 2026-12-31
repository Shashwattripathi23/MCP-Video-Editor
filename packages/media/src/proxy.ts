import { LOCAL_ONLY, runTool } from './ffmpeg.js';

const input = (file: string) => ['-v', 'error', '-y', ...LOCAL_ONLY, '-i', file];
const aac = ['-c:a', 'aac', '-b:a', '256k'];

/**
 * The preview copy: up to 1080 px on the short side at near-lossless quality, with a constant
 * frame rate and a keyframe twice a second so that seeking stays quick. Export never uses it.
 */
export async function makeVideoProxy(source: string, target: string, fps: number): Promise<void> {
  await runTool('ffmpeg', [
    ...input(source),
    '-vf',
    "scale=w='if(gt(iw,ih),-2,min(1080,iw))':h='if(gt(iw,ih),min(1080,ih),-2)',scale=trunc(iw/2)*2:trunc(ih/2)*2",
    '-r',
    String(fps),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-g',
    String(Math.round(fps / 2)),
    ...aac,
    '-movflags',
    '+faststart',
    target,
  ]);
}

export async function makeAudioProxy(source: string, target: string): Promise<void> {
  await runTool('ffmpeg', [...input(source), '-vn', ...aac, '-movflags', '+faststart', target]);
}

export async function makeThumbnail(source: string, target: string): Promise<void> {
  await runTool('ffmpeg', [...input(source), '-frames:v', '1', '-vf', 'scale=160:-2', target]);
}
