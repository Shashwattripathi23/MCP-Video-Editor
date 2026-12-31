import { describe, expect, it } from 'vitest';
import { readProbe } from './probe.js';

const format = { duration: '2.5' };

describe('readProbe', () => {
  it('tells video from music, ignoring cover art', () => {
    const video = readProbe({ format, streams: [{ codec_type: 'video' }] });
    expect(video).toEqual({ kind: 'video', durationSeconds: 2.5, hasAudio: false });
    const song = readProbe({
      format,
      streams: [{ codec_type: 'audio' }, { codec_type: 'video', disposition: { attached_pic: 1 } }],
    });
    expect(song.kind).toBe('audio');
  });

  it('reports size as displayed and the frame rate', () => {
    const stream = { codec_type: 'video', width: 1920, height: 1080, avg_frame_rate: '60000/1001' };
    const rotated = readProbe({
      format,
      streams: [{ ...stream, side_data_list: [{ rotation: -90 }] }],
    });
    expect(rotated).toMatchObject({ width: 1080, height: 1920 });
    expect(rotated.fps).toBeCloseTo(59.94, 2);
  });

  it('rejects files without a stream or a length, such as images', () => {
    expect(() => readProbe({ streams: [{ codec_type: 'video' }] })).toThrow('length');
    expect(() => readProbe({ format, streams: [] })).toThrow();
  });
});
