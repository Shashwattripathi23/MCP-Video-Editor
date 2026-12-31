import { serverMessage, WS_PATH, type MediaItem } from '@video-editor/protocol';
import type { Timeline } from '@video-editor/timeline';
import { useCallback, useEffect, useState } from 'react';

const RETRY_MS = 500;

/** Follows the project server, reconnecting whenever the link drops. */
export function useProject() {
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [connected, setConnected] = useState(false);
  /** What Claude added or altered in the latest change. */
  const [changed, setChanged] = useState<string[]>([]);

  /** Ignores a timeline older than the one shown. */
  const receive = useCallback((next: Timeline) => {
    setTimeline((current) => (current && current.revision > next.revision ? current : next));
  }, []);

  useEffect(() => {
    let socket: WebSocket;
    let retry: number | undefined;
    let stopped = false;

    const connect = () => {
      socket = new WebSocket(`ws://${window.location.host}${WS_PATH}`);
      socket.onopen = () => setConnected(true);
      socket.onmessage = (event: MessageEvent<string>) => {
        const message = serverMessage.parse(JSON.parse(event.data));
        if (message.type === 'media') setMedia(message.items);
        else {
          setTimeline(message.timeline);
          setChanged(message.changed ?? []);
        }
      };
      socket.onclose = () => {
        if (stopped) return;
        setConnected(false);
        retry = window.setTimeout(connect, RETRY_MS);
      };
    };
    connect();

    return () => {
      stopped = true;
      window.clearTimeout(retry);
      socket.close();
    };
  }, []);

  return { timeline, media, connected, changed, receive };
}
