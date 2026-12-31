import { SOUND_NAMES, type SoundName } from '@video-editor/protocol';
import { soundUrl } from './api.js';

interface Props {
  onAdd: (name: SoundName) => void;
}

/** The built-in effects: listen to one, or add it at the playhead. */
export function SoundLibrary({ onAdd }: Props) {
  return (
    <ul className="sounds">
      {SOUND_NAMES.map((name) => (
        <li key={name}>
          <button aria-label={`Play ${name}`} onClick={() => void new Audio(soundUrl(name)).play()}>
            ▶
          </button>
          <button title={`Add ${name} at the playhead`} onClick={() => onAdd(name)}>
            + {name}
          </button>
        </li>
      ))}
    </ul>
  );
}
