import { describe, expect, it } from 'vitest';
import { createProject } from './project.js';
import { retime } from './retime.js';

describe('retime', () => {
  it('doubles every frame number so that times in seconds are unchanged', () => {
    const { timeline } = createProject();
    timeline.tracks.video.push({
      id: 'a',
      mediaId: 'm',
      startFrame: 15,
      sourceIn: 30,
      sourceOut: 75,
      sourceDurationInFrames: 90,
    });
    timeline.tracks.text.push({ id: 't', text: 'x', startFrame: 3, durationInFrames: 9 });
    const doubled = retime(timeline, 2);
    expect(doubled.fps).toBe(60);
    expect(doubled.tracks.video[0]).toMatchObject({ startFrame: 30, sourceIn: 60, sourceOut: 150 });
    expect(doubled.tracks.text[0]).toMatchObject({ startFrame: 6, durationInFrames: 18 });
    expect(() => retime(timeline, 1.5)).toThrow(RangeError);
  });
});
