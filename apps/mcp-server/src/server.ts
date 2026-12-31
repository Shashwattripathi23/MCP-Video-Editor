import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ADD_TEXT_PATH,
  addTextResult,
  addTextShape,
  EXPORT_PATH,
  exportStatus,
  type ExportStatus,
} from '@video-editor/protocol';

/** Stateless: every tool call is forwarded to the project server. */
export function createMcpServer(projectServerUrl: string): McpServer {
  const server = new McpServer({ name: 'video-editor', version: '0.0.0' });

  server.registerTool(
    'add_text',
    {
      title: 'Add text',
      description: 'Add one text item to the video timeline. It appears in the editor at once.',
      inputSchema: addTextShape,
    },
    async (input) => {
      let response: Response;
      try {
        response = await fetch(projectServerUrl + ADD_TEXT_PATH, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(10_000),
        });
      } catch {
        return failure(
          `Could not reach the project server at ${projectServerUrl}. ` +
            'Ask the user to start it with "pnpm dev".',
        );
      }
      if (!response.ok) {
        return failure(`add_text failed (${response.status}): ${await response.text()}`);
      }
      const { item, revision } = addTextResult.parse(await response.json());
      return {
        content: [
          { type: 'text', text: `Added "${item.text}" (id ${item.id}), revision ${revision}.` },
        ],
      };
    },
  );

  /** Calls an export endpoint and puts the outcome into words. */
  const exportCall = async (init?: RequestInit): Promise<ExportStatus> => {
    const response = await fetch(projectServerUrl + EXPORT_PATH, {
      ...init,
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await response.json()) as unknown;
    if (!response.ok) throw new Error((body as { error?: string }).error ?? 'Export failed');
    return exportStatus.parse(body);
  };

  const report = async (work: () => Promise<ExportStatus>) => {
    try {
      const status = await work();
      return { content: [{ type: 'text' as const, text: describeExport(status) }] };
    } catch (error) {
      return failure(
        error instanceof TypeError
          ? `Could not reach the project server. Ask the user to start it with "pnpm dev".`
          : (error as Error).message,
      );
    }
  };

  server.registerTool(
    'export',
    {
      title: 'Export MP4',
      description:
        'Start rendering the timeline to a full quality MP4 in the background. ' +
        'Follow it with check_export.',
    },
    () =>
      report(() =>
        exportCall({
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        }),
      ),
  );

  server.registerTool(
    'check_export',
    {
      title: 'Check export',
      description:
        'Report export progress and the finished file. Waits up to a minute for it to finish.',
    },
    () =>
      report(async () => {
        const deadline = Date.now() + CHECK_WAIT_MS;
        let status = await exportCall();
        while (status.state === 'rendering' && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          // A request can be dropped while the server is busy preparing a render; ask again.
          status = await exportCall().catch(() => status);
        }
        return status;
      }),
  );

  return server;
}

/** Long enough to avoid many calls, well within Claude Desktop's limit of 240 seconds. */
const CHECK_WAIT_MS = 60_000;

function describeExport(status: ExportStatus): string {
  switch (status.state) {
    case 'idle':
      return 'No export has been started.';
    case 'rendering':
      return `Rendering: ${Math.round(status.progress * 100)}%. Call check_export again.`;
    case 'done': {
      const size = (status.sizeBytes / 1e6).toFixed(1);
      return `Done: ${status.file} (${status.width}x${status.height}, ${status.fps} fps, ${size} MB).`;
    }
    case 'failed':
      return `The export failed: ${status.error}`;
  }
}

function failure(message: string) {
  return { isError: true, content: [{ type: 'text' as const, text: message }] };
}
