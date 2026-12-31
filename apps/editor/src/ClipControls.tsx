import type { Transform } from '@video-editor/timeline';
import { NumberField } from './NumberField.js';

const DEFAULTS: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

/** Label, property, range, and the factor between the stored value and the one shown. */
const FIELDS: [string, keyof Transform, number, number, number][] = [
  ['X %', 'x', -200, 200, 1],
  ['Y %', 'y', -200, 200, 1],
  ['Size %', 'scale', 5, 500, 100],
  ['Rotate °', 'rotation', -360, 360, 1],
  ['Opacity %', 'opacity', 0, 100, 100],
];

interface Props {
  transform: Transform | undefined;
  /** Only the changed property, applied to the clip's latest transform. */
  onChange: (change: Partial<Transform>) => void;
}

/** Position, size, rotation and opacity of the selected clip. */
export function ClipControls({ transform = DEFAULTS, onChange }: Props) {
  return (
    <>
      {FIELDS.map(([label, property, min, max, factor]) => (
        <NumberField
          key={property}
          label={label}
          value={transform[property] * factor}
          min={min}
          max={max}
          onCommit={(value) => onChange({ [property]: value / factor })}
        />
      ))}
      <button onClick={() => onChange({ rotation: (transform.rotation + 90) % 360 })}>
        Turn 90°
      </button>
    </>
  );
}
