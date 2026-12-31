import {
  DEFAULT_TEXT_STYLE,
  TEXT_ANIMATIONS,
  TEXT_FONTS,
  type TextItem,
  type TextStyle,
} from '@video-editor/timeline';
import { NumberField } from './NumberField.js';

interface Props {
  item: TextItem;
  onText: (text: string) => void;
  /** Only the changed property, applied to the item's latest style. */
  onStyle: (change: Partial<TextStyle>) => void;
  onBehind: (behind: boolean) => void;
}

/** Words, font, color, placement and animation of the selected text. */
export function TextControls({ item, onText, onStyle, onBehind }: Props) {
  const style = { ...DEFAULT_TEXT_STYLE, ...item.style };

  return (
    <>
      <input
        key={item.text}
        aria-label="Text"
        defaultValue={item.text}
        maxLength={500}
        onBlur={(event) => onText(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />
      <label>
        Font{' '}
        <select
          value={style.font}
          onChange={(event) => onStyle({ font: event.target.value as TextStyle['font'] })}
        >
          {TEXT_FONTS.map((font) => (
            <option key={font}>{font}</option>
          ))}
        </select>
      </label>
      <label>
        Color{' '}
        <input
          key={style.color}
          type="color"
          defaultValue={style.color}
          // The native change event fires once the picker closes; React's fires on every drag.
          ref={(input) => {
            if (input) input.onchange = () => onStyle({ color: input.value });
          }}
        />
      </label>
      <NumberField
        label="Size"
        value={style.size}
        min={20}
        max={400}
        onCommit={(size) => onStyle({ size })}
      />
      <NumberField
        label="X %"
        value={style.x}
        min={-100}
        max={100}
        onCommit={(x) => onStyle({ x })}
      />
      <NumberField
        label="Y %"
        value={style.y}
        min={-100}
        max={100}
        onCommit={(y) => onStyle({ y })}
      />
      <button aria-pressed={item.behind ?? false} onClick={() => onBehind(!item.behind)}>
        behind person
      </button>
      <label>
        Animation{' '}
        <select
          value={style.animation}
          onChange={(event) => onStyle({ animation: event.target.value as TextStyle['animation'] })}
        >
          {TEXT_ANIMATIONS.map((animation) => (
            <option key={animation}>{animation}</option>
          ))}
        </select>
      </label>
    </>
  );
}
