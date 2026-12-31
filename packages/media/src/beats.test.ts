import { describe, expect, it } from 'vitest';
import { findAccents, findBeats } from './beats.js';

const RATE = 22_050;

/** Short clicks over a quiet tone and noise, starting part way into the file. */
function song(bpm: number, seconds: number, offset: number) {
  let seed = 1;
  const noise = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647 - 0.5;
  const samples = Float32Array.from(
    { length: seconds * RATE },
    (_, i) => 0.05 * Math.sin(i / 8) + 0.02 * noise(),
  );
  const beats: number[] = [];
  for (let time = offset; time < seconds - 0.1; time += 60 / bpm) {
    beats.push(time);
    for (let i = 0; i < 400; i++) {
      const at = Math.round(time * RATE) + i;
      samples[at] = (samples[at] ?? 0) + noise() * 1.6 * (1 - i / 400);
    }
  }
  return { samples, beats };
}

describe('findBeats', () => {
  it.each([75, 90, 100, 120, 128, 140, 160])(
    'finds every beat at %i BPM within 2 video frames',
    (bpm) => {
      const { samples, beats } = song(bpm, 20, 0.37);
      const found = findBeats(samples, RATE);
      for (const beat of beats) {
        const nearest = Math.min(...found.map((time) => Math.abs(time - beat)));
        expect(nearest).toBeLessThan(2 / 30);
      }
      expect(Math.abs(found.length - beats.length)).toBeLessThanOrEqual(2);
    },
  );

  it('finds a drop, and hits that fall between beats', () => {
    // Quiet clicks for 8 seconds, then the same clicks over loud bass.
    const { samples } = song(120, 20, 0.5);
    for (let i = 8 * RATE; i < samples.length; i++) {
      samples[i] = (samples[i] ?? 0) + 0.5 * Math.sin((2 * Math.PI * 55 * i) / RATE);
    }
    const offBeat = 4.25;
    for (let i = 0; i < 400; i++) {
      const at = Math.round(offBeat * RATE) + i;
      // A burst across all pitches, like the clicks themselves.
      samples[at] = (samples[at] ?? 0) + 0.8 * Math.sin(i * i) * (1 - i / 400);
    }
    const { drops, hits } = findAccents(samples, RATE);
    expect(drops).toHaveLength(1);
    expect(Math.abs((drops[0] ?? 0) - 8)).toBeLessThan(0.2);
    expect(hits.some((time) => Math.abs(time - offBeat) < 2 / 30)).toBe(true);
  });

  it('finds nothing in silence', () => {
    expect(findBeats(new Float32Array(RATE * 5), RATE)).toEqual([]);
  });
});
