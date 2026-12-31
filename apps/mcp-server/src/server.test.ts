import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { startProjectServer } from '@video-editor/project-server';
import { EDITS_PATH, serverMessage, WS_PATH } from '@video-editor/protocol';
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

describe('editing tools', () => {
  it("build a reel, keep the user's move, show frames and undo", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'video-editor-'));
    const server = await startProjectServer({
      projectFile: join(dir, 'project.json'),
      port: 0,
      allowedOrigins: [],
    });
    const socket = new WebSocket(server.url.replace('http', 'ws') + WS_PATH);
    const highlighted: (string[] | undefined)[] = [];
    socket.on('message', (data) => {
      const message = serverMessage.parse(JSON.parse(String(data)));
      if (message.type === 'timeline') highlighted.push(message.changed);
    });
    await new Promise((resolve) => socket.once('open', resolve));
    const client = await connectClient(server.url);
    const use = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      return { error: Boolean(result.isError), text: JSON.stringify(result.content) };
    };
    const title = (id: string, startFrame: number) => ({
      type: 'add',
      track: 'text',
      item: { id, text: id, startFrame, durationInFrames: 30 },
    });
    try {
      expect((await use('list_media')).text).toContain('whoosh');
      const first = await use('apply_edits', {
        baseRevision: 0,
        commands: [title('a', 0), title('b', 30)],
      });
      expect(first.text).toContain('revision 1');

      // The user drags an item; Claude's edit planned before that is refused.
      await fetch(server.url + EDITS_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          baseRevision: 1,
          commands: [{ type: 'move', id: 'a', startFrame: 90 }],
        }),
      });
      const stale = await use('apply_edits', { baseRevision: 1, commands: [title('c', 60)] });
      expect(stale).toMatchObject({ error: true });
      expect(stale.text).toContain('revision 2');
      await use('apply_edits', { baseRevision: 2, commands: [title('c', 60)] });
      const timeline = (await use('get_timeline')).text;
      expect(timeline).toContain('startFrame\\":90');
      await use('undo', { baseRevision: 3 });
      expect((await use('get_timeline')).text).not.toContain('\\"c\\"');

      await expect.poll(() => highlighted.length).toBe(5);
      expect(highlighted.slice(1)).toEqual([['a', 'b'], undefined, ['c'], []]);
    } finally {
      await client.close();
      socket.close();
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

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
