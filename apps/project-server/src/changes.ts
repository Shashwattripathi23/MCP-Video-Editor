import type { Tracks } from '@video-editor/timeline';

/** Ids of the items that are new or different, for the editor to point out. */
export function changedIds(before: Tracks, after: Tracks): string[] {
  const items = (tracks: Tracks) => [...tracks.video, ...tracks.text, ...tracks.music];
  const known = new Map(items(before).map((item) => [item.id, JSON.stringify(item)]));
  return items(after)
    .filter((item) => known.get(item.id) !== JSON.stringify(item))
    .map((item) => item.id);
}
