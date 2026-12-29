import { describe, expect, it } from 'vitest';
import { addText, createTimeline } from './timeline.js';

const item = { id: 'a', text: 'Hello', startFrame: 0, durationInFrames: 90 };

describe('addText', () => {
  it('appends the item and bumps the revision without mutating the input', () => {
    const before = createTimeline();
    const after = addText(before, item);
    expect(after.texts).toEqual([item]);
    expect(after.revision).toBe(1);
    expect(before).toEqual(createTimeline());
  });

  it('rejects fractional or negative frames and duplicate ids', () => {
    const timeline = addText(createTimeline(), item);
    expect(() => addText(timeline, { ...item, id: 'b', startFrame: 1.5 })).toThrow(RangeError);
    expect(() => addText(timeline, { ...item, id: 'b', durationInFrames: 0 })).toThrow(RangeError);
    expect(() => addText(timeline, item)).toThrow('Duplicate');
  });
});
