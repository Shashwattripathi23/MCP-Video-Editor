import type { Clip } from '@video-editor/timeline';
import { NumberField } from './NumberField.js';

const FADES = [0, 0.25, 0.5, 1, 2, 3];

interface Props {
  clip: Clip;
  onChange: (change: Partial<Clip>) => void;
}

/** Loudness and fades of the selected video or music clip. */
export function AudioControls({ clip, onChange }: Props) {
  const muted = clip.volume === 0;
  const fade = (label: string, property: 'fadeIn' | 'fadeOut') => (
    <label>
      {label}{' '}
      <select
        value={clip[property] ?? 0}
        onChange={(event) => onChange({ [property]: Number(event.target.value) })}
      >
        {FADES.map((seconds) => (
          <option key={seconds} value={seconds}>
            {seconds} s
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <NumberField
        label="Volume %"
        value={(clip.volume ?? 1) * 100}
        min={0}
        max={100}
        onCommit={(value) => onChange({ volume: value / 100 })}
      />
      <button aria-pressed={muted} onClick={() => onChange({ volume: muted ? 1 : 0 })}>
        mute
      </button>
      {fade('Fade in', 'fadeIn')}
      {fade('Fade out', 'fadeOut')}
    </>
  );
}
