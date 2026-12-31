import { useState } from 'react';

interface Props {
  label: string;
  /** How many clips on the timeline use the file. */
  uses: number;
  onDelete: () => void;
}

/** Two clicks, because deleting cannot be undone. */
export function DeleteButton({ label, uses, onDelete }: Props) {
  const [asking, setAsking] = useState(false);
  const onTimeline = uses
    ? ` and its ${uses} ${uses === 1 ? 'clip' : 'clips'} on the timeline`
    : '';
  return (
    <button
      className={asking ? 'delete asking' : 'delete'}
      aria-label={`${asking ? 'Confirm deleting' : 'Delete'} ${label}`}
      title={`Delete ${label}${onTimeline}. This cannot be undone.`}
      onClick={() => (asking ? onDelete() : setAsking(true))}
      onBlur={() => setAsking(false)}
      onMouseLeave={() => setAsking(false)}
    >
      {asking ? 'Delete?' : '✕'}
      {asking && uses > 0 && <small>{uses} in use</small>}
    </button>
  );
}
