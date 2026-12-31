import {
  EDITS_PATH,
  editResult,
  EXPORT_PATH,
  exportStatus,
  MEDIA_PATH,
  ORDER_PATH,
  REDO_PATH,
  mediaItemSchema,
  SETTINGS_PATH,
  SOUNDS_PATH,
  type MediaItem,
  type SoundName,
  UNDO_PATH,
  type ExportStatus,
} from '@video-editor/protocol';
import type { Aspect, Command, Timeline } from '@video-editor/timeline';

async function post(path: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(path, { method: 'POST', ...init });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = (body as { error?: string } | null)?.error;
    throw new Error(message ?? `The project server is not responding (${response.status})`);
  }
  return body;
}

const json = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export async function sendEdits(baseRevision: number, commands: Command[]): Promise<Timeline> {
  return editResult.parse(await post(EDITS_PATH, json({ baseRevision, commands }))).timeline;
}

export async function sendUndo(baseRevision: number): Promise<Timeline> {
  return editResult.parse(await post(UNDO_PATH, json({ baseRevision }))).timeline;
}

export async function sendAspect(baseRevision: number, aspect: Aspect): Promise<Timeline> {
  return editResult.parse(await post(SETTINGS_PATH, json({ baseRevision, aspect }))).timeline;
}

export async function importFile(file: File, as?: 'reference' | 'sound'): Promise<void> {
  const role = as ? `&role=${as}` : '';
  await post(`${MEDIA_PATH}?name=${encodeURIComponent(file.name)}${role}`, {
    headers: { 'content-type': 'application/octet-stream' },
    body: file,
  });
}

export async function deleteMedia(mediaId: string): Promise<void> {
  const response = await fetch(`${MEDIA_PATH}/${mediaId}`, { method: 'DELETE' });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Could not delete the file (${response.status})`);
  }
}

export async function orderClips(ids: string[]): Promise<void> {
  await post(ORDER_PATH, json({ ids }));
}

export async function startCutout(mediaId: string): Promise<void> {
  await post(`${MEDIA_PATH}/${mediaId}/cutout`, json({}));
}

export const cutoutUrl = (mediaId: string): string => `${MEDIA_PATH}/${mediaId}/cutout`;

export async function sendRedo(baseRevision: number): Promise<Timeline> {
  return editResult.parse(await post(REDO_PATH, json({ baseRevision }))).timeline;
}

export const soundUrl = (name: SoundName): string => `${SOUNDS_PATH}/${name}`;

export async function addSound(name: SoundName): Promise<MediaItem> {
  return mediaItemSchema.parse(await post(soundUrl(name), json({})));
}

export async function startExport(): Promise<ExportStatus> {
  return exportStatus.parse(await post(EXPORT_PATH, json({})));
}

export async function getExport(): Promise<ExportStatus> {
  const response = await fetch(EXPORT_PATH);
  if (!response.ok) throw new Error(`Could not read the export status (${response.status})`);
  return exportStatus.parse(await response.json());
}

export const exportFileUrl = `${EXPORT_PATH}/file`;

export const proxyUrl = (mediaId: string): string => `${MEDIA_PATH}/${mediaId}/proxy`;
export const thumbUrl = (mediaId: string): string => `${MEDIA_PATH}/${mediaId}/thumb`;
