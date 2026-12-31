import type { PlayerRef } from '@remotion/player';
import type { MediaItem } from '@video-editor/protocol';
import {
  ASPECTS,
  endOf,
  DEFAULT_TEXT_STYLE,
  type Clip,
  type ClipEffect,
  type Aspect,
  type Command,
  type TextItem,
  type TextStyle,
  type Timeline,
  type Transform,
} from '@video-editor/timeline';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addSound,
  deleteMedia,
  importFile,
  orderClips,
  sendAspect,
  sendEdits,
  sendRedo,
  sendUndo,
  startCutout,
} from './api.js';
import { AudioControls } from './AudioControls.js';
import { ClipControls } from './ClipControls.js';
import { addMedia, changeSpeed, closeGaps, cutOnBeat, timelineMarks, type Item } from './edits.js';
import { EffectControls } from './EffectControls.js';
import { ExportControl } from './ExportControl.js';
import { mediaLabel } from './labels.js';
import { MediaBin } from './MediaBin.js';
import { Preview } from './Preview.js';
import { TextControls } from './TextControls.js';
import { TimelineView } from './Timeline.js';
import { useProject } from './useProject.js';

export function App() {
  const { timeline, media, connected, changed, receive } = useProject();
  const [player, setPlayer] = useState<PlayerRef | null>(null);
  const [frame, setFrame] = useState(0);
  const [scale, setScale] = useState(2);
  const [selected, setSelected] = useState<string | null>(null);
  const [cutTo, setCutTo] = useState<'beats' | 'hits'>('beats');
  const [importing, setImporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const queue = useRef(Promise.resolve());
  const latest = useRef(timeline);

  useEffect(() => {
    if (timeline && timeline.revision >= (latest.current?.revision ?? 0)) latest.current = timeline;
  }, [timeline]);

  useEffect(() => {
    if (!player) return;
    const follow = ({ detail }: { detail: { frame: number } }) => setFrame(detail.frame);
    player.addEventListener('frameupdate', follow);
    return () => player.removeEventListener('frameupdate', follow);
  }, [player]);

  /** Edits run one after another, each planned on the result of the one before. */
  const change = useCallback(
    (request: (current: Timeline) => Promise<Timeline> | null) => {
      queue.current = queue.current.then(async () => {
        if (!latest.current) return;
        try {
          const next = await request(latest.current);
          if (next) {
            latest.current = next;
            receive(next);
          }
          setError(null);
        } catch (failure) {
          setError((failure as Error).message);
        }
      });
    },
    [receive],
  );

  const edit = useCallback(
    (plan: (current: Timeline) => Command[]) =>
      change((t) => {
        const commands = plan(t);
        return commands.length ? sendEdits(t.revision, commands) : null;
      }),
    [change],
  );
  const undo = useCallback(() => change((t) => sendUndo(t.revision)), [change]);
  const redo = useCallback(() => change((t) => sendRedo(t.revision)), [change]);
  const seek = (to: number) => {
    player?.seekTo(to);
    setFrame(to);
  };

  const all: Item[] = timeline ? Object.values(timeline.tracks).flat() : [];
  const inside = (item: Item) => frame > item.startFrame && frame < endOf(item);
  const chosen = all.find((item) => item.id === selected);
  const splitTarget = chosen && inside(chosen) ? chosen : timeline?.tracks.video.find(inside);
  const split = () => {
    if (!splitTarget) return;
    const newId = crypto.randomUUID();
    edit(() => [{ type: 'split', id: splitTarget.id, atFrame: frame, newId }]);
  };
  const remove = () => {
    if (chosen) edit(() => [{ type: 'delete', id: chosen.id }]);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { target } = event;
      if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (command && (key === 'y' || (key === 'z' && event.shiftKey))) redo();
      else if (command && key === 'z') undo();
      else if (event.ctrlKey || event.metaKey) return;
      else if (event.key === 's') split();
      else if (event.key === 'Delete' || event.key === 'Backspace') remove();
      else if (event.key === ' ') player?.toggle();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function importAll(files: File[], as?: 'reference' | 'sound') {
    setError(null);
    for (const file of files) {
      setImporting(file.name);
      try {
        await importFile(file, as);
      } catch (failure) {
        setError(`${file.name}: ${(failure as Error).message}`);
      }
    }
    setImporting(null);
  }

  async function removeFile(item: MediaItem) {
    setError(null);
    try {
      await deleteMedia(item.id);
    } catch (failure) {
      setError(`${mediaLabel(item)}: ${(failure as Error).message}`);
    }
  }

  const addToTimeline = (item: MediaItem) => {
    const id = crypto.randomUUID();
    edit((t) => [addMedia(t.tracks, item, id, frame)]);
  };

  const addText = () => {
    const id = crypto.randomUUID();
    const item = { id, text: 'New text', startFrame: frame, durationInFrames: 60 };
    edit(() => [{ type: 'add', track: 'text', item }]);
    setSelected(id);
  };

  const chosenText = timeline?.tracks.text.find((item) => item.id === selected);
  const chosenClip = timeline?.tracks.video.find((clip) => clip.id === selected);

  /*
   * There is no command for changing an item: it is replaced under the same id in one batch,
   * built from the item as it is when the batch is sent, so that quick changes all stick.
   */
  const rewrite = (change: Partial<TextItem>) =>
    edit((t) => {
      const item = t.tracks.text.find((other) => other.id === selected);
      if (!item) return [];
      return [
        { type: 'delete', id: item.id },
        { type: 'add', track: 'text', item: { ...item, ...change } },
      ];
    });
  const retype = (text: string) => {
    if (text.trim() && text !== chosenText?.text) rewrite({ text });
  };
  const restyle = (change: Partial<TextStyle>) =>
    edit((t) => {
      const item = t.tracks.text.find((other) => other.id === selected);
      if (!item) return [];
      const style = { ...DEFAULT_TEXT_STYLE, ...item.style, ...change };
      return [
        { type: 'delete', id: item.id },
        { type: 'add', track: 'text', item: { ...item, style } },
      ];
    });
  const reshape = (change: Partial<Transform>) =>
    edit((t) => {
      const clip = t.tracks.video.find((other) => other.id === selected);
      if (!clip) return [];
      const transform = {
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        ...clip.transform,
        ...change,
      };
      return [
        { type: 'delete', id: clip.id },
        { type: 'add', track: 'video', item: { ...clip, transform } },
      ];
    });

  /** Like reshape, for any other property of the clip. */
  const adjust = (change: (clip: Clip) => Partial<Clip>) =>
    edit((t) => {
      const track = t.tracks.music.some((other) => other.id === selected) ? 'music' : 'video';
      const clip = t.tracks[track].find((other) => other.id === selected);
      if (!clip) return [];
      return [
        { type: 'delete', id: clip.id },
        { type: 'add', track, item: { ...clip, ...change(clip) } },
      ];
    });
  const chosenSound =
    chosenClip && !chosenClip.still
      ? chosenClip
      : timeline?.tracks.music.find((clip) => clip.id === selected);
  const toggle = (effect: ClipEffect) =>
    adjust(({ effects = [] }) => ({
      effects: effects.includes(effect)
        ? effects.filter((other) => other !== effect)
        : [...effects, effect],
    }));

  const progressOf = (mediaId: string) => media.find((item) => item.id === mediaId)?.cutout;
  /** Turns the cut-out on or off, and has the file processed the first time. */
  const cutOut = (clip: Clip) => {
    const progress = progressOf(clip.mediaId);
    const failedOrNew = progress === undefined || progress < 0;
    const on = !clip.cutout || failedOrNew;
    adjust(() => ({ cutout: on }));
    if (on && failedOrNew) {
      void startCutout(clip.mediaId).catch((failure: Error) => setError(failure.message));
    }
  };

  const marks = (kind: 'beats' | 'hits' | 'drops') =>
    timeline ? timelineMarks(timeline.tracks, media, kind) : [];
  const [beats, hits, drops] = [marks('beats'), marks('hits'), marks('drops')];

  const label = (item: Item) => {
    if ('text' in item) return item.text;
    const source = media.find((m) => m.id === item.mediaId);
    return source ? mediaLabel(source) : 'Missing file';
  };

  return (
    <main>
      <header>
        <h1>Video Editor</h1>
        <p role="status">
          {connected
            ? `Live, revision ${timeline?.revision ?? 0}`
            : 'Waiting for the project server…'}
        </p>
        <label className="ratio">
          Ratio{' '}
          <select
            value={timeline?.aspect ?? '9:16'}
            disabled={!timeline}
            onChange={(event) => {
              const aspect = event.target.value as Aspect;
              change((t) => sendAspect(t.revision, aspect));
            }}
          >
            {ASPECTS.map((aspect) => (
              <option key={aspect}>{aspect}</option>
            ))}
          </select>
        </label>
        {changed.length > 0 && <p className="claude-note">Claude changed {changed.length}</p>}
        <ExportControl disabled={!connected} />
        {error && <p role="alert">{error}</p>}
      </header>
      <MediaBin
        media={media}
        fps={timeline?.fps ?? 30}
        importing={importing}
        onImport={(files, as) => void importAll(files, as)}
        onAddSound={(name) => {
          setError(null);
          addSound(name).then(addToTimeline, (failure: Error) => setError(failure.message));
        }}
        onAdd={addToTimeline}
        uses={(mediaId) =>
          all.filter((item) => 'mediaId' in item && item.mediaId === mediaId).length
        }
        onDelete={(item) => void removeFile(item)}
        onReorder={(ids) =>
          void orderClips(ids).catch((failure: Error) => setError(failure.message))
        }
      />
      <div className="stage">
        {timeline && (
          <Preview
            ref={setPlayer}
            timeline={timeline}
            cutouts={media.filter((item) => item.cutout === 1).map((item) => item.id)}
          />
        )}
      </div>
      <div className="toolbar">
        <button onClick={undo}>Undo</button>
        <button onClick={redo}>Redo</button>
        <button onClick={split} disabled={!splitTarget}>
          Split
        </button>
        <button onClick={remove} disabled={!chosen}>
          Delete
        </button>
        <button onClick={() => edit((t) => closeGaps(t.tracks))}>Close gaps</button>
        <button
          onClick={() =>
            edit((t) =>
              cutOnBeat(
                t.tracks,
                timelineMarks(t.tracks, media, cutTo),
                timelineMarks(t.tracks, media, 'drops'),
              ),
            )
          }
          disabled={!beats.length}
          title={beats.length ? 'Move every cut onto the music' : 'Add music first'}
        >
          Cut on
        </button>
        <select
          aria-label="What to cut on"
          value={cutTo}
          onChange={(event) => setCutTo(event.target.value as 'beats' | 'hits')}
        >
          <option value="beats">every beat</option>
          <option value="hits">every hit</option>
        </select>
        <button onClick={addText}>Add text</button>
        {chosenText && (
          <TextControls
            key={chosenText.id}
            item={chosenText}
            onText={retype}
            onStyle={restyle}
            onBehind={(behind) => rewrite({ behind })}
          />
        )}
        {chosenClip && (
          <>
            <ClipControls key={chosenClip.id} transform={chosenClip.transform} onChange={reshape} />
            <EffectControls
              clip={chosenClip}
              progress={progressOf(chosenClip.mediaId)}
              onCutout={() => cutOut(chosenClip)}
              onChange={(change) => adjust(() => change)}
              onToggle={toggle}
              onSpeed={(speed) =>
                edit((t) =>
                  changeSpeed(t.tracks, chosenClip.id, speed as NonNullable<Clip['speed']>),
                )
              }
            />
          </>
        )}
        {chosenSound && (
          <AudioControls
            key={chosenSound.id}
            clip={chosenSound}
            onChange={(change) => adjust(() => change)}
          />
        )}
        <span className="time">
          {(frame / (timeline?.fps ?? 30)).toFixed(2)} s, frame {frame}
        </span>
        <label>
          Zoom
          <input
            type="range"
            min={0.5}
            max={8}
            step={0.5}
            value={scale}
            onChange={(event) => setScale(Number(event.target.value))}
          />
        </label>
      </div>
      {timeline && (
        <TimelineView
          timeline={timeline}
          labels={label}
          frame={frame}
          scale={scale}
          selected={selected}
          changed={changed}
          beats={beats}
          hits={hits}
          drops={drops}
          onSelect={setSelected}
          onSeek={seek}
          onEdit={(commands) => edit(() => commands)}
        />
      )}
    </main>
  );
}
