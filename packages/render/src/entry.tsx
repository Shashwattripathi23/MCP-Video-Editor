/** The page Remotion loads in a headless browser to render the export. */
import { createProject, type Timeline } from '@video-editor/timeline';
import { Composition, registerRoot } from 'remotion';
import { CANVAS, reelDuration } from './layout.js';
import { Reel } from './Reel.js';

/** Props cross into the browser as JSON, so sources are a table rather than a function. */
type ExportProps = {
  timeline: Timeline;
  sources: Record<string, string>;
  cutouts: Record<string, string>;
};

function ExportReel({ timeline, sources, cutouts }: ExportProps) {
  return (
    <Reel
      timeline={timeline}
      sourceUrl={(mediaId) => sources[mediaId] ?? ''}
      cutoutUrl={(mediaId) => cutouts[mediaId]}
    />
  );
}

function Root() {
  return (
    <Composition
      id="Reel"
      component={ExportReel}
      defaultProps={{ timeline: createProject().timeline, sources: {}, cutouts: {} } as ExportProps}
      durationInFrames={1}
      fps={30}
      width={CANVAS['9:16'].width}
      height={CANVAS['9:16'].height}
      calculateMetadata={({ props }) => ({
        durationInFrames: reelDuration(props.timeline),
        fps: props.timeline.fps,
        ...CANVAS[props.timeline.aspect],
      })}
    />
  );
}

registerRoot(Root);
