import { Player, type PlayerRef } from '@remotion/player';
import { CANVAS, Reel, reelDuration } from '@video-editor/render';
import type { Timeline } from '@video-editor/timeline';
import { useMemo, type Ref } from 'react';
import { cutoutUrl, proxyUrl } from './api.js';

interface Props {
  timeline: Timeline;
  /** Ids of the videos whose cut-out is finished. */
  cutouts: string[];
  ref: Ref<PlayerRef>;
}

export function Preview({ timeline, cutouts, ref }: Props) {
  const { width, height } = CANVAS[timeline.aspect];
  const ready = cutouts.join();
  const inputProps = useMemo(
    () => ({
      timeline,
      sourceUrl: proxyUrl,
      cutoutUrl: (id: string) => (ready.includes(id) ? cutoutUrl(id) : undefined),
    }),
    [timeline, ready],
  );
  return (
    <Player
      ref={ref}
      component={Reel}
      inputProps={inputProps}
      durationInFrames={reelDuration(timeline)}
      fps={timeline.fps}
      compositionWidth={width}
      compositionHeight={height}
      // The largest size of this shape that fits the stage.
      style={{
        width: `min(100cqw, ${(100 * width) / height}cqh)`,
        aspectRatio: `${width} / ${height}`,
      }}
      controls
    />
  );
}
