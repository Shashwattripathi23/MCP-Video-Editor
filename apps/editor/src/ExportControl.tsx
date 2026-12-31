import type { ExportStatus } from '@video-editor/protocol';
import { useEffect, useState } from 'react';
import { exportFileUrl, getExport, startExport } from './api.js';

const POLL_MS = 1000;

export function ExportControl({ disabled }: { disabled: boolean }) {
  const [status, setStatus] = useState<ExportStatus>({ state: 'idle' });
  const [error, setError] = useState<string | null>(null);

  // Also picks up exports that Claude starts.
  useEffect(() => {
    const read = () => void getExport().then(setStatus, () => undefined);
    read();
    const timer = window.setInterval(read, POLL_MS);
    return () => window.clearInterval(timer);
  }, []);

  const rendering = status.state === 'rendering';
  const start = () => {
    setError(null);
    startExport().then(setStatus, (failure: Error) => setError(failure.message));
  };

  return (
    <div className="export">
      <button onClick={start} disabled={disabled || rendering}>
        {rendering ? `Exporting ${Math.round(status.progress * 100)}%` : 'Export MP4'}
      </button>
      {status.state === 'done' && (
        <a href={exportFileUrl} download title={status.file}>
          Download ({status.width}×{status.height}, {status.fps} fps,{' '}
          {(status.sizeBytes / 1e6).toFixed(1)} MB)
        </a>
      )}
      {status.state === 'failed' && <span role="alert">Export failed: {status.error}</span>}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
