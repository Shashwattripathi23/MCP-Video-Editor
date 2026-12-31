import {
  durationOf,
  endOf,
  layerOf,
  MAX_LAYERS,
  type Command,
  type Timeline,
  type TrackName,
} from '@video-editor/timeline';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { clampTrim, planMove, snap, type Edge, type Item } from './edits.js';

const SNAP_PIXELS = 8;
/** While dragging, holding the pointer this close to a side scrolls the timeline. */
const EDGE_PIXELS = 40;
const SCROLL_STEP = 12;

interface Drag {
  track: TrackName;
  item: Item;
  mode: 'move' | Edge;
  originX: number;
  delta: number;
  /** The video layer under the pointer. */
  layer: number;
}

interface Props {
  timeline: Timeline;
  labels: (item: Item) => string;
  frame: number;
  scale: number;
  selected: string | null;
  /** Items Claude just added or altered, to point out. */
  changed: string[];
  /** Frames where the music's beats, other hits and drops fall. */
  beats: number[];
  hits: number[];
  drops: number[];
  onSelect: (id: string | null) => void;
  onSeek: (frame: number) => void;
  onEdit: (commands: Command[]) => void;
}

export function TimelineView(props: Props) {
  const {
    timeline,
    labels,
    frame,
    scale,
    selected,
    changed,
    beats,
    hits,
    drops,
    onSelect,
    onSeek,
    onEdit,
  } = props;
  const [drag, setDrag] = useState<Drag | null>(null);
  const { tracks, fps } = timeline;
  const view = useRef<HTMLDivElement>(null);
  const pointerX = useRef(0);
  const dragging = drag !== null;
  /** The pointer's position along the timeline's content, however far it is scrolled. */
  const along = (clientX: number) => clientX + (view.current?.scrollLeft ?? 0);

  useEffect(() => {
    if (!dragging) return;
    const timer = window.setInterval(() => {
      const element = view.current;
      if (!element) return;
      const { left, right } = element.getBoundingClientRect();
      const x = pointerX.current;
      const step =
        x < left + EDGE_PIXELS ? -SCROLL_STEP : x > right - EDGE_PIXELS ? SCROLL_STEP : 0;
      const before = element.scrollLeft;
      element.scrollLeft += step;
      if (element.scrollLeft === before) return;
      setDrag(
        (current) => current && { ...current, delta: x + element.scrollLeft - current.originX },
      );
    }, 30);
    return () => window.clearInterval(timer);
  }, [dragging]);
  const all: Item[] = [...tracks.video, ...tracks.text, ...tracks.music];
  // One empty layer is kept above the highest, to drag clips into.
  const top = Math.min(Math.max(0, ...tracks.video.map(layerOf)) + 1, MAX_LAYERS - 1);
  const lanes: { track: TrackName; layer: number }[] = [
    { track: 'text', layer: 0 },
    ...Array.from({ length: top + 1 }, (_, i) => ({ track: 'video' as const, layer: top - i })),
    // The song, then a lane for each layer of sound effects in use.
    ...[...new Set([0, ...tracks.music.map(layerOf)])]
      .sort((a, b) => a - b)
      .map((layer) => ({ track: 'music' as const, layer })),
  ];

  /** The video layer at a height on screen, or the given one if the pointer is elsewhere. */
  function layerAt(clientY: number, otherwise: number): number {
    for (const lane of view.current?.querySelectorAll<HTMLElement>('[data-track="video"]') ?? []) {
      const box = lane.getBoundingClientRect();
      if (clientY >= box.top && clientY <= box.bottom) return Number(lane.dataset.layer);
    }
    return otherwise;
  }
  const seconds = Math.ceil(Math.max(0, ...all.map(endOf)) / fps) + 5;

  /** Where the dragged edge or item would land if released now. */
  function landing({ track, item, mode, delta }: Drag): number {
    const frames = Math.round(delta / scale);
    const targets = [
      0,
      frame,
      ...beats,
      ...hits,
      ...drops,
      ...all.filter((o) => o.id !== item.id).flatMap((o) => [o.startFrame, endOf(o)]),
    ];
    const reach = SNAP_PIXELS / scale;
    if (mode === 'move') {
      return Math.max(0, snap(item.startFrame + frames, durationOf(item), targets, reach));
    }
    const edge = mode === 'start' ? item.startFrame : endOf(item);
    return clampTrim(tracks, track, item, mode, snap(edge + frames, 0, targets, reach));
  }

  function shown(item: Item): { start: number; length: number } {
    if (drag?.item.id !== item.id) return { start: item.startFrame, length: durationOf(item) };
    const at = landing(drag);
    if (drag.mode === 'move') return { start: at, length: durationOf(item) };
    return drag.mode === 'start'
      ? { start: at, length: endOf(item) - at }
      : { start: item.startFrame, length: at - item.startFrame };
  }

  function press(
    event: PointerEvent<HTMLElement>,
    track: TrackName,
    item: Item,
    mode: Drag['mode'],
  ) {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelect(item.id);
    pointerX.current = event.clientX;
    const originX = along(event.clientX);
    setDrag({ track, item, mode, originX, delta: 0, layer: layerOf(item) });
  }

  function release() {
    if (!drag) return;
    setDrag(null);
    const changesLayer = drag.layer !== layerOf(drag.item);
    if (Math.abs(drag.delta) < 3 && !changesLayer) return;
    const at = landing(drag);
    const { track, item, mode } = drag;
    if (mode === 'move') {
      const layer = track === 'video' ? drag.layer : undefined;
      return onEdit(planMove(tracks, track, item.id, at, layer));
    }
    if (at === (mode === 'start' ? item.startFrame : endOf(item))) return;
    const change = mode === 'start' ? { startFrame: at } : { endFrame: at };
    onEdit([{ type: 'trim', id: item.id, ...change }]);
  }

  const handlers = (track: TrackName, item: Item, mode: Drag['mode']) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => press(event, track, item, mode),
    // The handles sit inside the item, so stop their events from being handled twice.
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      event.stopPropagation();
      pointerX.current = event.clientX;
      const x = along(event.clientX);
      const y = event.clientY;
      setDrag((current) => {
        if (!current) return current;
        const moving = current.track === 'video' && current.mode === 'move';
        const layer = moving ? layerAt(y, current.layer) : current.layer;
        return { ...current, delta: x - current.originX, layer };
      });
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      event.stopPropagation();
      release();
    },
    onPointerCancel: () => setDrag(null),
  });

  function scrub(event: PointerEvent<HTMLDivElement>) {
    if (event.buttons !== 1) return;
    const { left } = event.currentTarget.getBoundingClientRect();
    onSeek(Math.max(0, Math.round((event.clientX - left) / scale)));
  }

  return (
    <div
      className="timeline"
      ref={view}
      // A mouse wheel scrolls along time.
      onWheel={(event) => {
        event.currentTarget.scrollLeft += event.deltaY;
      }}
    >
      <div className="lanes" style={{ width: seconds * fps * scale }}>
        <div
          className="ruler"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            scrub(event);
          }}
          onPointerMove={scrub}
        >
          {Array.from({ length: seconds }, (_, second) => (
            <span key={second} style={{ left: second * fps * scale }}>
              {second}s
            </span>
          ))}
        </div>
        {lanes.map(({ track, layer }) => (
          <div
            key={`${track}${layer}`}
            className={
              drag?.track === 'video' && track === 'video' && drag.layer === layer
                ? 'lane target'
                : 'lane'
            }
            data-track={track}
            data-layer={layer}
            onPointerDown={() => onSelect(null)}
          >
            {(tracks[track] as Item[])
              .filter((item) => layerOf(item) === layer)
              .map((item) => {
                const { start, length } = shown(item);
                return (
                  <div
                    key={item.id}
                    className={[
                      'item',
                      track,
                      selected === item.id && 'selected',
                      changed.includes(item.id) && 'claude',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{ left: start * scale, width: length * scale }}
                    {...handlers(track, item, 'move')}
                  >
                    <span className="handle start" {...handlers(track, item, 'start')} />
                    <span className="label">{labels(item)}</span>
                    <span className="handle end" {...handlers(track, item, 'end')} />
                  </div>
                );
              })}
          </div>
        ))}
        {(
          [
            ['hit', hits],
            ['beat', beats],
            ['drop', drops],
          ] as const
        ).map(([kind, frames]) =>
          frames.map((at) => (
            <div key={`${kind}${at}`} className={kind} style={{ left: at * scale }} />
          )),
        )}
        <div className="playhead" style={{ left: frame * scale }} />
      </div>
    </div>
  );
}
