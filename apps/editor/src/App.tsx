import { useTimeline } from './useTimeline.js';

export function App() {
  const { timeline, connected } = useTimeline();

  return (
    <main>
      <h1>Video Editor</h1>
      <p role="status">
        {connected
          ? `Live, revision ${timeline?.revision ?? 0}`
          : 'Waiting for the project server…'}
      </p>
      <ul>
        {timeline?.tracks.text.map((item) => (
          <li key={item.id}>
            {item.text}{' '}
            <small>
              (frame {item.startFrame}, {item.durationInFrames} long)
            </small>
          </li>
        ))}
      </ul>
    </main>
  );
}
