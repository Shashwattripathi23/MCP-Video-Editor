import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ADD_TEXT_PATH, addTextResult, addTextShape } from '@video-editor/protocol';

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

  return server;
}

function failure(message: string) {
  return { isError: true, content: [{ type: 'text' as const, text: message }] };
}
