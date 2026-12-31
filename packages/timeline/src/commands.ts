import { EditError } from './errors.js';
import { MAX_FRAME, type Clip, type Command, type TextItem, type Tracks } from './schema.js';

type Item = Clip | TextItem;

const isClip = (item: Item): item is Clip => 'mediaId' in item;

export function durationOf(item: Item): number {
  return isClip(item) ? item.sourceOut - item.sourceIn : item.durationInFrames;
}

export const layerOf = (item: Item): number => ('mediaId' in item ? (item.layer ?? 0) : 0);

export function endOf(item: Item): number {
  return item.startFrame + durationOf(item);
}

/**
 * Applies one command without touching the input. Overlaps are checked for the whole batch
 * by assertValid, so a batch may pass through them, for example when swapping two clips.
 */
export function applyCommand(tracks: Tracks, command: Command): Tracks {
  switch (command.type) {
    case 'add':
      if (find(tracks, command.item.id)) throw invalid(`Id already in use: ${command.item.id}`);
      return command.track === 'text'
        ? { ...tracks, text: [...tracks.text, command.item] }
        : { ...tracks, [command.track]: [...tracks[command.track], command.item] };
    case 'trim':
      return replace(tracks, command.id, (item) => [trim(item, command)]);
    case 'split':
      if (find(tracks, command.newId)) throw invalid(`Id already in use: ${command.newId}`);
      return replace(tracks, command.id, (item) => split(item, command));
    case 'move':
      return replace(tracks, command.id, (item) => {
        const moved = { ...item, startFrame: command.startFrame };
        if (command.layer === undefined) return [moved];
        if (!tracks.video.some((clip) => clip.id === item.id)) {
          throw invalid('Only video and photo clips have layers');
        }
        return [{ ...moved, layer: command.layer }];
      });
    case 'delete':
      return replace(tracks, command.id, () => []);
  }
}

/** Sorts every track by time and checks the rules that span items. */
export function assertValid(tracks: Tracks): Tracks {
  const sorted: Tracks = {
    video: [...tracks.video].sort(byStart),
    text: [...tracks.text].sort(byStart),
    music: [...tracks.music].sort(byStart),
  };
  const ids = new Set<string>();
  for (const item of [...sorted.video, ...sorted.text, ...sorted.music]) {
    if (ids.has(item.id)) throw invalid(`Duplicate id: ${item.id}`);
    ids.add(item.id);
    if (durationOf(item) < 1) throw invalid(`${item.id} must last at least 1 frame`);
    if (endOf(item) > MAX_FRAME) throw invalid(`${item.id} ends past the maximum length`);
    if (isClip(item) && item.sourceOut > item.sourceDurationInFrames) {
      throw invalid(`${item.id} reads past the end of its source`);
    }
  }
  // Text may overlap. Music, and each video layer, show one thing at a time.
  for (const name of ['video', 'music'] as const) {
    const last = new Map<number, Clip>();
    for (const clip of sorted[name]) {
      const previous = last.get(layerOf(clip));
      if (previous && endOf(previous) > clip.startFrame) {
        throw invalid(`${previous.id} and ${clip.id} overlap on the ${name} track`);
      }
      last.set(layerOf(clip), clip);
    }
  }
  return sorted;
}

function trim(
  item: Item,
  { startFrame, endFrame }: { startFrame?: number | undefined; endFrame?: number | undefined },
): Item {
  if (startFrame === undefined && endFrame === undefined) {
    throw invalid('trim needs startFrame, endFrame or both');
  }
  const start = startFrame ?? item.startFrame;
  const end = endFrame ?? endOf(item);
  if (end <= start) throw invalid(`${item.id} must last at least 1 frame`);
  if (!isClip(item)) return { ...item, startFrame: start, durationInFrames: end - start };

  const sourceIn = item.sourceIn + (start - item.startFrame);
  if (sourceIn < 0) throw invalid(`${item.id} has no source material before its start`);
  return { ...item, startFrame: start, sourceIn, sourceOut: sourceIn + (end - start) };
}

function split(item: Item, { atFrame, newId }: { atFrame: number; newId: string }): Item[] {
  if (atFrame <= item.startFrame || atFrame >= endOf(item)) {
    throw invalid(`Frame ${atFrame} is not inside ${item.id}`);
  }
  const second = { ...trim(item, { startFrame: atFrame }), id: newId };
  const first = trim(item, { endFrame: atFrame });
  if (!isClip(first) || !isClip(second)) return [first, second];
  // A fade out belongs to where the clip ended, so only the second half keeps it.
  delete first.fadeOut;
  return [first, withoutEntrance(second)];
}

/** A fade in, flash, punch or transition belongs to where the clip began, not to a later cut in it. */
function withoutEntrance(clip: Clip): Clip {
  const rest = { ...clip };
  delete rest.transition;
  delete rest.effects;
  delete rest.fadeIn;
  const lasting = clip.effects?.filter((effect) => effect === 'shake');
  return lasting?.length ? { ...rest, effects: lasting } : rest;
}

function find(tracks: Tracks, id: string): Item | undefined {
  return [...tracks.video, ...tracks.text, ...tracks.music].find((item) => item.id === id);
}

/** Swaps the item with the given id for zero or more items on the same track. */
function replace(tracks: Tracks, id: string, change: (item: Item) => Item[]): Tracks {
  if (!find(tracks, id)) throw invalid(`No item with id ${id}`);
  const update = <T extends Item>(items: T[]): T[] =>
    // change() returns the same kind of item it is given.
    items.flatMap((item) => (item.id === id ? (change(item) as T[]) : [item]));
  return { video: update(tracks.video), text: update(tracks.text), music: update(tracks.music) };
}

const byStart = (a: Item, b: Item): number => a.startFrame - b.startFrame;

const invalid = (message: string): EditError => new EditError('invalid_edit', message);
