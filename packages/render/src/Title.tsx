import { DEFAULT_TEXT_STYLE, type TextFont, type TextItem } from '@video-editor/timeline';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

/** Fonts that come with Windows, so preview and export draw the same letters. */
export const FONTS: Record<TextFont, string> = {
  'Segoe UI': '"Segoe UI", system-ui, sans-serif',
  Impact: 'Impact, sans-serif',
  'Arial Black': '"Arial Black", sans-serif',
  Bahnschrift: 'Bahnschrift, sans-serif',
  Georgia: 'Georgia, serif',
  'Times New Roman': '"Times New Roman", serif',
  'Courier New': '"Courier New", monospace',
  'Segoe Script': '"Segoe Script", cursive',
};

const ENTRANCE_SECONDS = 0.3;
const TYPED_PER_SECOND = 20;

/** One text item, with its entrance animation. Times are in seconds so any frame rate matches. */
export function Title({ item }: { item: TextItem }) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const { font, color, size, x, y, animation } = { ...DEFAULT_TEXT_STYLE, ...item.style };

  const progress = interpolate(frame, [0, ENTRANCE_SECONDS * fps], [0, 1], {
    extrapolateRight: 'clamp',
  });
  const fades = animation === 'fade' || animation === 'pop' || animation === 'slide up';
  const grow =
    animation === 'pop'
      ? interpolate(spring({ frame, fps, config: { damping: 11 } }), [0, 1], [0.4, 1])
      : 1;
  const rise = animation === 'slide up' ? (1 - progress) * height * 0.06 : 0;
  const typed =
    animation === 'typewriter'
      ? Math.floor((frame / fps) * TYPED_PER_SECOND) + 1
      : item.text.length;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 80px' }}>
      <div
        style={{
          color,
          font: `700 ${size}px/1.2 ${FONTS[font]}`,
          textAlign: 'center',
          textShadow: '0 4px 24px rgba(0, 0, 0, 0.8)',
          whiteSpace: 'pre-wrap',
          opacity: fades ? progress : 1,
          transform: `translate(${(x / 100) * width}px, ${(y / 100) * height + rise}px) scale(${grow})`,
        }}
      >
        {item.text.slice(0, typed)}
        {/* Untyped letters keep their space, so the line does not shift while typing. */}
        <span style={{ visibility: 'hidden' }}>{item.text.slice(typed)}</span>
      </div>
    </AbsoluteFill>
  );
}
