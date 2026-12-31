import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type { InferenceSession, Tensor } from 'onnxruntime-node';
import { findTool, LOCAL_ONLY, MediaError } from './ffmpeg.js';

const MODEL_URL =
  'https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx';

/** Robust Video Matting. GPL-3.0, so it is downloaded by the user and not shipped. */
export const modelPath = (): string =>
  process.env.VIDEO_EDITOR_MATTE_MODEL ??
  fileURLToPath(new URL('../../../models/rvm_mobilenetv3_fp32.onnx', import.meta.url));

/** Scales a size down to a limit on one of its sides, keeping both sides even. */
export function fit(width: number, height: number, side: number, limit: number) {
  const factor = Math.min(1, limit / side);
  const even = (value: number) => Math.max(2, Math.round((value * factor) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export interface CutoutSource {
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
}

/**
 * Writes a WebM holding only the people in a video, the rest transparent. The model finds them
 * in a small copy of each frame; the colours come from the original.
 */
export async function makeCutout(
  source: string,
  target: string,
  { width, height, fps, durationSeconds }: CutoutSource,
  onProgress: (done: number) => void,
  signal: AbortSignal,
): Promise<void> {
  if (!existsSync(modelPath())) {
    throw new MediaError(`Download ${MODEL_URL} and save it as ${modelPath()}`);
  }
  const ort = await import('onnxruntime-node');
  const session = await ort.InferenceSession.create(modelPath(), { executionProviders: ['cpu'] });

  const small = fit(width, height, Math.min(width, height), 540);
  const out = fit(width, height, Math.max(width, height), 1920);
  const rate = String(Math.min(60, fps));
  const decoder = start(signal, [
    ...['-i', source, '-vf', `fps=${rate},scale=${small.width}:${small.height}`],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
  ]);
  const encoder = start(signal, [
    ...['-y', '-i', source, ...['-f', 'rawvideo', '-pix_fmt', 'gray']],
    ...['-s', `${small.width}x${small.height}`, '-r', rate, '-i', 'pipe:0', '-filter_complex'],
    `[0:v]fps=${rate},scale=${out.width}:${out.height}[c];` +
      `[1:v]scale=${out.width}:${out.height}[a];[c][a]alphamerge=shortest=1,format=yuva420p`,
    ...['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-crf', '20', '-b:v', '0', '-an'],
    ...['-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-auto-alt-ref', '0', target],
  ]);

  try {
    const matte = matter(ort, session, small);
    const frameBytes = small.width * small.height * 3;
    const total = Math.max(1, durationSeconds * Number(rate));
    let pending = Buffer.alloc(0);
    let frames = 0;
    for await (const chunk of decoder.child.stdout as AsyncIterable<Buffer>) {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= frameBytes) {
        signal.throwIfAborted();
        const alpha = await matte(pending.subarray(0, frameBytes));
        pending = pending.subarray(frameBytes);
        if (!encoder.child.stdin.write(alpha)) await once(encoder.child.stdin, 'drain');
        onProgress(Math.min(0.99, ++frames / total));
      }
    }
    await decoder.finished;
    encoder.child.stdin.end();
    await encoder.finished;
  } finally {
    decoder.child.kill();
    encoder.child.kill();
    await session.release();
  }
}

/** The alpha of each frame in turn. The model remembers earlier frames, which steadies edges. */
function matter(
  ort: typeof import('onnxruntime-node'),
  session: InferenceSession,
  { width, height }: { width: number; height: number },
) {
  const blank = () => new ort.Tensor('float32', new Float32Array(1), [1, 1, 1, 1]);
  let memory: Tensor[] = [blank(), blank(), blank(), blank()];
  const ratio = new ort.Tensor('float32', new Float32Array([360 / Math.max(width, height)]), [1]);
  const pixels = width * height;
  const input = new Float32Array(pixels * 3);

  return async (rgb: Buffer): Promise<Buffer> => {
    for (let i = 0; i < pixels; i++) {
      for (let channel = 0; channel < 3; channel++) {
        input[channel * pixels + i] = (rgb[i * 3 + channel] ?? 0) / 255;
      }
    }
    const [r1i, r2i, r3i, r4i] = memory as [Tensor, Tensor, Tensor, Tensor];
    const src = new ort.Tensor('float32', input, [1, 3, height, width]);
    const output = await session.run({ src, r1i, r2i, r3i, r4i, downsample_ratio: ratio }, [
      'pha',
      'r1o',
      'r2o',
      'r3o',
      'r4o',
    ]);
    memory = ['r1o', 'r2o', 'r3o', 'r4o'].map((name) => output[name] as Tensor);
    const alpha = output.pha?.data as Float32Array;
    return Buffer.from(Uint8Array.from(alpha, (value) => Math.round(value * 255)));
  };
}

function start(signal: AbortSignal, args: string[]) {
  const child = spawn(findTool('ffmpeg'), ['-v', 'error', ...LOCAL_ONLY_PIPE, ...args], {
    stdio: ['pipe', 'pipe', 'pipe'],
    signal,
  }) as ChildProcessByStdio<Writable, Readable, Readable>;
  let errors = '';
  child.stderr.on('data', (data: Buffer) => (errors = (errors + data.toString()).slice(-2000)));
  // A process that fails early closes its pipes; the exit code below reports why.
  child.stdin.on('error', () => undefined);
  const finished = new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new MediaError(`ffmpeg failed: ${errors.trim()}`)),
    );
  });
  finished.catch(() => undefined);
  return { child, finished };
}

/** Like LOCAL_ONLY, and allows the pipes used here. */
const LOCAL_ONLY_PIPE = LOCAL_ONLY.map((part) =>
  part.startsWith('file,') ? `${part},pipe` : part,
);
