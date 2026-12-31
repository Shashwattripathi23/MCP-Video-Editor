import { readdir } from 'node:fs/promises';
import { SOUND_NAMES } from '@video-editor/protocol';
import { expect, it } from 'vitest';

it('has a file for every sound offered, and offers every file', async () => {
  const files = await readdir(new URL('../../../assets/sounds/', import.meta.url));
  const names = files.filter((file) => file.endsWith('.mp3')).map((file) => file.slice(0, -4));
  expect(names.sort()).toEqual([...SOUND_NAMES].sort());
});
