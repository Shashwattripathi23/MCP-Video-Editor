/** All times are whole frames. Phase 1 adds video and music tracks. */
export const DEFAULT_FPS = 30;

export interface TextItem {
  id: string;
  text: string;
  startFrame: number;
  durationInFrames: number;
}

export interface Timeline {
  version: 1;
  revision: number;
  fps: number;
  texts: TextItem[];
}

export function createTimeline(fps: number = DEFAULT_FPS): Timeline {
  return { version: 1, revision: 0, fps, texts: [] };
}

/** Returns a new timeline with the item appended and the revision bumped. */
export function addText(timeline: Timeline, item: TextItem): Timeline {
  assertFrame('startFrame', item.startFrame, 0);
  assertFrame('durationInFrames', item.durationInFrames, 1);
  if (timeline.texts.some((existing) => existing.id === item.id)) {
    throw new Error(`Duplicate text id: ${item.id}`);
  }
  return { ...timeline, revision: timeline.revision + 1, texts: [...timeline.texts, item] };
}

function assertFrame(name: string, value: number, min: number): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${name} must be a whole number of at least ${min}, got ${value}`);
  }
}
