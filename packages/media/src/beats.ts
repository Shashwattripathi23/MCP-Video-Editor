import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { findTool, LOCAL_ONLY, MediaError } from './ffmpeg.js';

const RATE = 22_050;
const WINDOW = 1024;
const HOP = 512;
/** Tempos outside this range are read as half or double. */
const MIN_BPM = 60;
const MAX_BPM = 180;
/** How strongly beats are held to an even spacing. */
const STEADINESS = 100;

/** The times, in seconds, of the beats in mono audio. */
export function findBeats(samples: Float32Array, rate: number = RATE): number[] {
  const strength = onsetStrength(samples);
  const frameSeconds = HOP / rate;
  const period = beatPeriod(strength, frameSeconds);
  if (!period) return [];

  // Choose the chain of frames that are both loud onsets and one period apart.
  const score = new Float64Array(strength.length);
  const previous = new Int32Array(strength.length).fill(-1);
  for (let i = 0; i < strength.length; i++) {
    let best = 0;
    const last = Math.floor(i - period / 2);
    for (let j = Math.max(0, Math.ceil(i - period * 2)); j <= last; j++) {
      const value = (score[j] ?? 0) - STEADINESS * Math.log((i - j) / period) ** 2;
      if (value > best) {
        best = value;
        previous[i] = j;
      }
    }
    score[i] = (strength[i] ?? 0) + best;
  }

  let end = 0;
  for (let i = Math.max(0, score.length - Math.ceil(period)); i < score.length; i++) {
    if ((score[i] ?? 0) > (score[end] ?? 0)) end = i;
  }
  const beats: number[] = [];
  for (let i = end; i >= 0; i = previous[i] ?? -1) {
    beats.push((i * HOP + WINDOW / 2) / rate);
  }
  return beats.reverse();
}

/** A hit this many times louder than the usual rise in loudness is worth cutting on. */
const HIT_STRENGTH = 2;
/** Loudness is compared over this long on either side of a drop, in tenths of a second. */
const AROUND = 20;
/** How much louder the bass must get for a moment to count as a drop. */
const DROP_DECIBELS = 6;
/** And how close it must then come to the song's usual loud level. */
const LOUD_WITHIN = 9;

export interface Accents {
  beats: number[];
  /** Every sharp sound, on the beat or not. */
  hits: number[];
  /** Where the song suddenly opens up: the bass comes back much louder. */
  drops: number[];
}

/** Everything in mono audio that an edit might be cut to, as times in seconds. */
export function findAccents(samples: Float32Array, rate: number = RATE): Accents {
  const hits = findHits(onsetStrength(samples), rate);
  return { beats: findBeats(samples, rate), hits, drops: findDrops(samples, rate, hits) };
}

function findHits(strength: Float64Array, rate: number): number[] {
  const hits: number[] = [];
  strength.forEach((value, i) => {
    const around = strength.subarray(Math.max(0, i - 4), i + 5);
    if (value >= HIT_STRENGTH && around.every((other) => other <= value)) {
      hits.push((i * HOP + WINDOW / 2) / rate);
    }
  });
  return hits;
}

function findDrops(samples: Float32Array, rate: number, hits: number[]): number[] {
  // Bass loudness in decibels, a tenth of a second at a time.
  const step = Math.round(rate / 10);
  const keep = Math.exp((-2 * Math.PI * 150) / rate);
  let once = 0;
  let twice = 0;
  const bass = Array.from({ length: Math.floor(samples.length / step) }, (_, n) => {
    let energy = 0;
    for (let i = n * step; i < (n + 1) * step; i++) {
      once = keep * once + (1 - keep) * (samples[i] ?? 0);
      twice = keep * twice + (1 - keep) * once;
      energy += twice * twice;
    }
    return 10 * Math.log10(energy / step + 1e-9);
  });

  const mean = (from: number, to: number) =>
    bass.slice(from, to).reduce((sum, v) => sum + v, 0) / (to - from);
  const loud = [...bass].sort((a, z) => a - z)[Math.floor(bass.length * 0.75)] ?? 0;
  const jumps = bass.map((_, i) => {
    if (i < AROUND || i + AROUND > bass.length) return 0;
    const after = mean(i, i + AROUND);
    // A rise from silence to something still quiet is not a drop.
    return after > loud - LOUD_WITHIN ? after - mean(i - AROUND, i) : 0;
  });

  return jumps.flatMap((jump, i) => {
    const nearby = jumps.slice(Math.max(0, i - 2 * AROUND), i + 2 * AROUND);
    if (jump < DROP_DECIBELS || jump < Math.max(...nearby)) return [];
    // Put it exactly on the sound that starts the drop, if there is one close by.
    const time = i / 10;
    const [nearest] = [...hits].sort((a, z) => Math.abs(a - time) - Math.abs(z - time));
    return [nearest !== undefined && Math.abs(nearest - time) <= 0.2 ? nearest : time];
  });
}

/** How much each short slice of sound gets louder than the one before, across frequencies. */
function onsetStrength(samples: Float32Array): Float64Array {
  const frames = Math.max(0, Math.floor((samples.length - WINDOW) / HOP) + 1);
  const taper = Float64Array.from(
    { length: WINDOW },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW),
  );
  const flux = new Float64Array(frames);
  let before = new Float64Array(WINDOW / 2);
  for (let frame = 0; frame < frames; frame++) {
    const real = Float64Array.from(taper, (w, i) => w * (samples[frame * HOP + i] ?? 0));
    const imaginary = new Float64Array(WINDOW);
    fft(real, imaginary);
    const now = Float64Array.from(before, (_, k) =>
      Math.log1p(Math.hypot(real[k] ?? 0, imaginary[k] ?? 0)),
    );
    for (let k = 0; k < now.length; k++) {
      flux[frame] = (flux[frame] ?? 0) + Math.max(0, (now[k] ?? 0) - (before[k] ?? 0));
    }
    before = now;
  }

  // Keep what stands out from the surrounding second, scaled to a common loudness.
  const reach = 21;
  const peaks = flux.map((value, i) => {
    const around = flux.subarray(Math.max(0, i - reach), i + reach + 1);
    return Math.max(0, value - around.reduce((sum, v) => sum + v, 0) / around.length);
  });
  const spread = Math.sqrt(peaks.reduce((sum, v) => sum + v * v, 0) / Math.max(1, peaks.length));
  return spread > 1e-6 ? peaks.map((v) => v / spread) : peaks.fill(0);
}

/** The spacing of beats in envelope frames: the lag at which the onsets best repeat. */
function beatPeriod(onsets: Float64Array, frameSeconds: number): number | null {
  // Spread each onset over its neighbours: a period is rarely a whole number of slices, and
  // without this a double period can line up better than the true one.
  const strength = onsets.map(
    (value, i) => value + 0.5 * ((onsets[i - 1] ?? 0) + (onsets[i + 1] ?? 0)),
  );
  const shortest = Math.floor(60 / MAX_BPM / frameSeconds);
  const longest = Math.ceil(60 / MIN_BPM / frameSeconds);
  let best = 0;
  let period: number | null = null;
  for (let lag = shortest; lag <= Math.min(longest, strength.length - 1); lag++) {
    let sum = 0;
    for (let i = lag; i < strength.length; i++)
      sum += (strength[i] ?? 0) * (strength[i - lag] ?? 0);
    // Favour ordinary tempos, around 120, over their halves and doubles.
    const bias = Math.exp(-0.5 * Math.log2((lag * frameSeconds) / 0.5) ** 2);
    const value = (sum / (strength.length - lag)) * bias;
    if (value > best) {
      best = value;
      period = lag;
    }
  }
  return period;
}

/** In place radix-2 Fourier transform. The length must be a power of two. */
function fft(real: Float64Array, imaginary: Float64Array): void {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j] ?? 0, real[i] ?? 0];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const cos = Math.cos(step * k);
        const sin = Math.sin(step * k);
        const a = start + k;
        const b = a + size / 2;
        const re = (real[b] ?? 0) * cos - (imaginary[b] ?? 0) * sin;
        const im = (real[b] ?? 0) * sin + (imaginary[b] ?? 0) * cos;
        real[b] = (real[a] ?? 0) - re;
        imaginary[b] = (imaginary[a] ?? 0) - im;
        real[a] = (real[a] ?? 0) + re;
        imaginary[a] = (imaginary[a] ?? 0) + im;
      }
    }
  }
}

/** Decodes a music file and finds what to cut to in it. */
export async function detectAccents(file: string): Promise<Accents> {
  try {
    const { stdout } = await promisify(execFile)(
      findTool('ffmpeg'),
      [
        ...['-v', 'error', ...LOCAL_ONLY.map((p) => (p.startsWith('file,') ? `${p},pipe` : p))],
        ...['-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', 'pipe:1'],
      ],
      { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 },
    );
    return findAccents(
      new Float32Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.length / 4)),
    );
  } catch (error) {
    throw new MediaError(`Could not analyze the music: ${(error as Error).message.slice(0, 500)}`);
  }
}
