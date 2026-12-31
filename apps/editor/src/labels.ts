import type { MediaItem } from '@video-editor/protocol';

/** The name a file goes by in the editor: clips are numbered, music keeps its file name. */
export const mediaLabel = (item: MediaItem): string =>
  item.number
    ? `Clip ${item.number}`
    : item.role === 'sound'
      ? item.name.replace(/\.[a-z0-9]+$/i, '')
      : item.name;
