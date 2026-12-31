import type { MediaItem } from '@video-editor/protocol';
import { useState, type DragEvent } from 'react';
import { proxyUrl, thumbUrl } from './api.js';
import { DeleteButton } from './DeleteButton.js';
import { moveId } from './edits.js';
import { mediaLabel } from './labels.js';

interface Props {
  media: MediaItem[];
  fps: number;
  importing: string | null;
  onImport: (files: File[], reference: boolean) => void;
  onAdd: (item: MediaItem) => void;
  /** How many clips on the timeline use a file. */
  uses: (mediaId: string) => number;
  onDelete: (item: MediaItem) => void;
  /** All clip ids, in their new order. */
  onReorder: (ids: string[]) => void;
}

export function MediaBin({
  media,
  fps,
  importing,
  onImport,
  onAdd,
  uses,
  onDelete,
  onReorder,
}: Props) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const reference = media.filter((item) => item.role === 'reference').at(-1);
  const clips = media.filter((item) => item.role === 'clip');
  const music = media.filter((item) => item.role === 'music');

  const importButton = (text: string, accept: string, many: boolean, isReference: boolean) => (
    <label className="import">
      {text}
      <input
        type="file"
        accept={accept}
        multiple={many}
        disabled={importing !== null}
        onChange={(event) => {
          onImport([...(event.target.files ?? [])], isReference);
          event.target.value = '';
        }}
      />
    </label>
  );

  const deleteButton = (item: MediaItem) => (
    <DeleteButton label={mediaLabel(item)} uses={uses(item.id)} onDelete={() => onDelete(item)} />
  );

  const clipIds = clips.map((item) => item.id);
  const moveTo = (id: string, position: number) => {
    const next = moveId(clipIds, id, position);
    if (next.some((other, index) => other !== clipIds[index])) onReorder(next);
  };
  const endDrag = () => {
    setDragged(null);
    setOver(null);
  };

  /** Clips can be dragged, or moved with the arrow keys on their handle. */
  const reorderable = (item: MediaItem) =>
    item.role === 'clip'
      ? {
          draggable: true,
          className: over === item.id && dragged !== item.id ? 'clip over' : 'clip',
          onDragStart: () => setDragged(item.id),
          onDragOver: (event: DragEvent) => {
            if (!dragged) return;
            event.preventDefault();
            setOver(item.id);
          },
          onDrop: (event: DragEvent) => {
            event.preventDefault();
            if (dragged) moveTo(dragged, clipIds.indexOf(item.id));
            endDrag();
          },
          onDragEnd: endDrag,
        }
      : {};

  const row = (item: MediaItem) => (
    <li key={item.id} {...reorderable(item)}>
      {item.role === 'clip' && (
        <button
          className="grip"
          aria-label={`Move ${mediaLabel(item)}: drag, or press up or down`}
          title="Drag to rearrange"
          onKeyDown={(event) => {
            const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
            if (!step) return;
            event.preventDefault();
            moveTo(item.id, clipIds.indexOf(item.id) + step);
          }}
        >
          ⠿
        </button>
      )}
      {item.kind !== 'audio' ? <img src={thumbUrl(item.id)} alt="" /> : <span>♪</span>}
      <span title={item.name}>
        {mediaLabel(item)}
        <small>
          {item.kind === 'image' ? 'Photo' : `${(item.durationInFrames / fps).toFixed(1)} s`}
          {item.number ? ` · ${item.name}` : ''}
        </small>
      </span>
      <button onClick={() => onAdd(item)} aria-label={`Add ${mediaLabel(item)} to the timeline`}>
        Add
      </button>
      {deleteButton(item)}
    </li>
  );

  return (
    <div className="bin">
      {importing && <p className="importing">Importing {importing}…</p>}
      <section aria-label="Reference video">
        <h2>Reference video</h2>
        {reference ? (
          <>
            <video key={reference.id} src={proxyUrl(reference.id)} controls preload="metadata" />
            <p className="hint" title={reference.name}>
              {reference.name}
            </p>
            {deleteButton(reference)}
          </>
        ) : (
          <p className="hint">A video whose style you want. It will be analyzed later.</p>
        )}
        {importButton(reference ? 'Replace video' : 'Add video', 'video/*', false, true)}
      </section>
      <section aria-label="My clips">
        <h2>My clips</h2>
        <ul className="clips">{clips.map(row)}</ul>
        {importButton(
          clips.length ? '+ Add more clips' : '+ Add clips',
          'video/*,image/jpeg,image/png,image/webp',
          true,
          false,
        )}
        <h2>Music</h2>
        <ul>{music.map(row)}</ul>
        {importButton('+ Add music', 'audio/*', true, false)}
      </section>
    </div>
  );
}
