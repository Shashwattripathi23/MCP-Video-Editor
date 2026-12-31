import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { startProjectServer } from '@video-editor/project-server';
import { serverMessage, WS_PATH } from '@video-editor/protocol';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createMcpServer } from './server.js';

async function connectClient(projectServerUrl: string): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(projectServerUrl).connect(serverSide);
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(clientSide);
  return client;
}

describe('add_text tool', () => {
  it('reaches a connected editor within 1 second', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'video-editor-'));
    const server = await startProjectServer({
      projectFile: join(dir, 'project.json'),
      port: 0,
      allowedOrigins: [],
    });
    const socket = new WebSocket(server.url.replace('http', 'ws') + WS_PATH);
    const texts: string[][] = [];
    const updated = new Promise<void>((resolve) => {
      socket.on('message', (data) => {
        const message = serverMessage.parse(JSON.parse(String(data)));
        if (message.type !== 'timeline') return;
        const { timeline } = message;
        texts.push(timeline.tracks.text.map((item) => item.text));
        if (texts.length === 2) resolve();
      });
    });
    const client = await connectClient(server.url);
    try {
      const startedAt = performance.now();
      const result = await client.callTool({ name: 'add_text', arguments: { text: 'Hi' } });
      await updated;
      expect(performance.now() - startedAt).toBeLessThan(1000);
      expect(result.isError).toBeFalsy();
      expect(texts).toEqual([[], ['Hi']]);
    } finally {
      await client.close();
      socket.close();
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('says how to fix it when the project server is not running', async () => {
    const client = await connectClient('http://127.0.0.1:1');
    const result = await client.callTool({ name: 'add_text', arguments: { text: 'Hi' } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('pnpm dev');
    await client.close();
  });
});
