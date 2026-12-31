interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
}

/** A number box that reports its value when left, kept within its range. */
export function NumberField({ label, value, min, max, onCommit }: Props) {
  return (
    <label>
      {label}
      <input
        // Remounted when the stored value changes, such as after undo.
        key={value}
        type="number"
        min={min}
        max={max}
        defaultValue={Math.round(value)}
        onBlur={(event) => {
          const typed = event.target.valueAsNumber;
          if (Number.isNaN(typed) || typed === Math.round(value)) return;
          onCommit(Math.min(max, Math.max(min, typed)));
        }}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />
    </label>
  );
}
