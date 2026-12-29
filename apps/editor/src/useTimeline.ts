import { DEFAULT_PORT, SERVER_HOST, serverMessage, WS_PATH } from '@video-editor/protocol';
import type { Timeline } from '@video-editor/timeline';
import { useEffect, useState } from 'react';

const RETRY_MS = 500;

/** Follows the project server, reconnecting whenever the link drops. */
export function useTimeline(): { timeline: Timeline | null; connected: boolean } {
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let socket: WebSocket;
    let retry: number | undefined;
    let stopped = false;

    const connect = () => {
      socket = new WebSocket(`ws://${SERVER_HOST}:${DEFAULT_PORT}${WS_PATH}`);
      socket.onopen = () => setConnected(true);
      socket.onmessage = (event: MessageEvent<string>) => {
        setTimeline(serverMessage.parse(JSON.parse(event.data)).timeline);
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

  return { timeline, connected };
}
