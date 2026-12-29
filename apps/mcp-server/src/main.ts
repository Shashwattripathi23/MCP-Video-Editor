import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_PORT, SERVER_HOST } from '@video-editor/protocol';
import { createMcpServer } from './server.js';

// stdout carries the protocol; log to stderr only.
const server = createMcpServer(`http://${SERVER_HOST}:${DEFAULT_PORT}`);
await server.connect(new StdioServerTransport());
