import {
  CLIP_EFFECTS,
  COLOR_LOOKS,
  MASKS,
  SPEEDS,
  TRANSITIONS,
  type Clip,
  type ClipEffect,
} from '@video-editor/timeline';
import { NumberField } from './NumberField.js';

interface Props {
  clip: Clip;
  onChange: (change: Partial<Clip>) => void;
  onToggle: (effect: ClipEffect) => void;
  onSpeed: (speed: number) => void;
  /** How far the person cut-out of this file is, if one was asked for. */
  progress: number | undefined;
  onCutout: () => void;
}

/** Speed, color, entrance and effects of the selected clip. */
export function EffectControls({ clip, onChange, onToggle, onSpeed, progress, onCutout }: Props) {
  const working = clip.cutout && progress !== undefined && progress >= 0 && progress < 1;
  return (
    <>
      {!clip.still && (
        <label>
          Speed{' '}
          <select value={clip.speed ?? 1} onChange={(event) => onSpeed(Number(event.target.value))}>
            {SPEEDS.map((speed) => (
              <option key={speed} value={speed}>
                {speed}×
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Look{' '}
        <select
          value={clip.look ?? 'none'}
          onChange={(event) => onChange({ look: event.target.value as Clip['look'] })}
        >
          {COLOR_LOOKS.map((look) => (
            <option key={look}>{look}</option>
          ))}
        </select>
      </label>
      <label>
        Transition{' '}
        <select
          value={clip.transition ?? 'cut'}
          onChange={(event) => onChange({ transition: event.target.value as Clip['transition'] })}
        >
          {TRANSITIONS.map((transition) => (
            <option key={transition}>{transition}</option>
          ))}
        </select>
      </label>
      <label>
        Mask{' '}
        <select
          value={clip.mask ?? 'none'}
          onChange={(event) => onChange({ mask: event.target.value as Clip['mask'] })}
        >
          {MASKS.map((mask) => (
            <option key={mask}>{mask}</option>
          ))}
        </select>
      </label>
      {!clip.still &&
        (['x', 'y'] as const).map((axis) => (
          <NumberField
            key={axis}
            label={axis === 'x' ? 'Frame ↔ %' : 'Frame ↕ %'}
            value={clip.focus?.[axis] ?? 50}
            min={0}
            max={100}
            onCommit={(value) =>
              onChange({ focus: { x: 50, y: 50, ...clip.focus, [axis]: value } })
            }
          />
        ))}
      {!clip.still && (
        <button aria-pressed={clip.cutout ?? false} onClick={onCutout}>
          {working
            ? `cutting out ${Math.round(progress * 100)}%`
            : clip.cutout && progress === -1
              ? 'cut out failed, retry'
              : 'cut out person'}
        </button>
      )}
      {CLIP_EFFECTS.map((effect) => (
        <button
          key={effect}
          aria-pressed={clip.effects?.includes(effect) ?? false}
          onClick={() => onToggle(effect)}
        >
          {effect}
        </button>
      ))}
    </>
  );
}
