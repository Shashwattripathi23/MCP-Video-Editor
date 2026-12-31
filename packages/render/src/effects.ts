import type { Clip, ColorLook, MaskShape } from '@video-editor/timeline';
import type { CSSProperties } from 'react';
import { interpolate } from 'remotion';

export const LOOK_FILTERS: Record<ColorLook, string> = {
  none: 'none',
  'black and white': 'grayscale(1) contrast(1.1)',
  warm: 'sepia(0.3) saturate(1.3)',
  cool: 'hue-rotate(12deg) saturate(0.9) brightness(1.03)',
  vivid: 'saturate(1.5) contrast(1.1)',
  faded: 'contrast(0.85) saturate(0.8) brightness(1.1)',
};

/**
 * Shapes are cut from the clip's own box. A circle's radius follows the shorter side, so it is
 * round whatever the box.
 */
export const MASK_PATHS: Record<MaskShape, string | undefined> = {
  none: undefined,
  circle: 'circle(closest-side at 50% 50%)',
  oval: 'ellipse(50% 50% at 50% 50%)',
  rounded: 'inset(0 round 8%)',
  diamond: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)',
};

/** Seconds, so that the motion is the same at any frame rate. */
const TRANSITION = 0.3;
const PUNCH = 0.25;
const FLASH = 0.2;

/** 0 at the start of a clip, 1 once `seconds` have passed. */
const progress = (frame: number, fps: number, seconds: number): number =>
  interpolate(frame, [0, seconds * fps], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

/** How a clip's transition and motion effects move the whole picture at one frame. */
export function motion(clip: Clip, frame: number, fps: number): CSSProperties {
  const effects = clip.effects ?? [];
  const entered = 1 - (1 - progress(frame, fps, TRANSITION)) ** 3;
  let scale = 1;
  let x = 0;
  let y = 0;
  const style: CSSProperties = {};

  if (clip.transition === 'fade') style.opacity = entered;
  if (clip.transition === 'slide') x = (1 - entered) * 100;
  if (clip.transition === 'wipe') style.clipPath = `inset(0 ${(1 - entered) * 100}% 0 0)`;
  if (clip.transition === 'zoom') {
    style.opacity = entered;
    scale *= 0.6 + 0.4 * entered;
  }
  if (effects.includes('zoom punch')) {
    scale *= 1 + 0.25 * (1 - progress(frame, fps, PUNCH)) ** 2;
  }
  if (effects.includes('shake')) {
    // Two unrelated waves look random but render the same every time. Zoomed to hide the edges.
    const time = frame / fps;
    x += Math.sin(time * 71) * 1.2;
    y += Math.cos(time * 53) * 0.8;
    scale *= 1.05;
  }
  return { ...style, transform: `translate(${x}%, ${y}%) scale(${scale})` };
}

/** Opacity of the white frame laid over a clip with a flash. */
export const flashOpacity = (clip: Clip, frame: number, fps: number): number =>
  clip.effects?.includes('flash') && frame >= 0 ? 1 - progress(frame, fps, FLASH) : 0;
