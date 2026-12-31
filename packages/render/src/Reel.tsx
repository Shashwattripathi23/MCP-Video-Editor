import { layerOf, type Clip, type Timeline } from '@video-editor/timeline';
import {
  AbsoluteFill,
  Html5Audio,
  Img,
  OffthreadVideo,
  Sequence,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { objectPosition, volumeAt } from './clipSettings.js';
import { flashOpacity, LOOK_FILTERS, MASK_PATHS, motion } from './effects.js';
import { CANVAS } from './layout.js';
import { Title } from './Title.js';

export type ReelProps = {
  timeline: Timeline;
  /** Preview passes the small copies; export will pass the originals. */
  sourceUrl: (mediaId: string) => string;
  /** The people of a video on a transparent background, once that has been made. */
  cutoutUrl?: (mediaId: string) => string | undefined;
};

function Picture({
  clip,
  src,
  canvas,
  person = false,
}: {
  clip: Clip;
  src: string;
  canvas: { width: number; height: number };
  /** Set when drawing the cut-out copy laid over text. */
  person?: boolean;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const speed = clip.speed ?? 1;
  const { x = 0, y = 0, scale = 1, rotation = 0, opacity = 1 } = clip.transform ?? {};
  // A quarter turn swaps the box's sides, so that the turned picture still fills the frame.
  const turned = Math.abs(rotation) % 180 === 90;
  const width = turned ? canvas.height : canvas.width;
  const height = turned ? canvas.width : canvas.height;
  const style = {
    position: 'absolute',
    width,
    height,
    left: (canvas.width - width) / 2 + (x / 100) * canvas.width,
    top: (canvas.height - height) / 2 + (y / 100) * canvas.height,
    transform: `rotate(${rotation}deg) scale(${scale})`,
    opacity,
    filter: LOOK_FILTERS[clip.look ?? 'none'],
    clipPath: MASK_PATHS[clip.mask ?? 'none'],
  } as const;
  const flash = person ? 0 : flashOpacity(clip, frame, fps);

  // Video is cropped to fill its box; a photo is shown whole.
  const picture = clip.still ? (
    <Img src={src} style={{ ...style, objectFit: 'contain' }} />
  ) : (
    // No trimAfter: the surrounding sequence ends the clip, and a trimmed end would be
    // measured before the speed is applied.
    <OffthreadVideo
      src={src}
      trimBefore={Math.round(clip.sourceIn * speed)}
      playbackRate={speed}
      pauseWhenBuffering
      transparent={person}
      // The cut-out copy is silent; the picture under it carries the sound.
      volume={(at) => volumeAt(clip, at, fps)}
      style={{ ...style, objectFit: 'cover', objectPosition: objectPosition(clip) }}
    />
  );
  return (
    <>
      <AbsoluteFill style={motion(clip, frame, fps)}>{picture}</AbsoluteFill>
      {flash > 0 && <AbsoluteFill style={{ backgroundColor: 'white', opacity: flash }} />}
    </>
  );
}

/** The one description of how a timeline looks, shared by preview and export. */
export function Reel({ timeline: { tracks, fps, aspect }, sourceUrl, cutoutUrl }: ReelProps) {
  const canvas = CANVAS[aspect];
  // Later elements are drawn on top.
  const layered = [...tracks.video].sort((a, b) => layerOf(a) - layerOf(b));
  const main = layered.filter((clip) => layerOf(clip) === 0);
  const overlays = layered.filter((clip) => layerOf(clip) > 0);

  const picture = (clip: Clip, src: string, person = false) => (
    <Sequence
      key={`${clip.id}${person ? ' person' : ''}`}
      from={clip.startFrame}
      durationInFrames={clip.sourceOut - clip.sourceIn}
      premountFor={fps}
    >
      <Picture clip={clip} src={src} canvas={canvas} person={person} />
    </Sequence>
  );
  const titles = (behind: boolean) =>
    tracks.text
      .filter((item) => Boolean(item.behind) === behind)
      .map((item) => (
        <Sequence key={item.id} from={item.startFrame} durationInFrames={item.durationInFrames}>
          <Title item={item} />
        </Sequence>
      ));

  return (
    <AbsoluteFill style={{ backgroundColor: 'black' }}>
      {main.map((clip) => picture(clip, sourceUrl(clip.mediaId)))}
      {titles(true)}
      {main.map((clip) => {
        const src = clip.cutout ? cutoutUrl?.(clip.mediaId) : undefined;
        return src ? picture(clip, src, true) : null;
      })}
      {overlays.map((clip) => picture(clip, sourceUrl(clip.mediaId)))}
      {tracks.music.map((clip) => (
        <Sequence
          key={clip.id}
          from={clip.startFrame}
          durationInFrames={clip.sourceOut - clip.sourceIn}
          premountFor={fps}
        >
          <Html5Audio
            src={sourceUrl(clip.mediaId)}
            trimBefore={clip.sourceIn}
            trimAfter={clip.sourceOut}
            volume={(at) => volumeAt(clip, at, fps)}
          />
        </Sequence>
      ))}
      {titles(false)}
    </AbsoluteFill>
  );
}
