import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT } from '@video-editor/protocol';
import { startProjectServer } from './server.js';

const projectFile =
  process.env.VIDEO_EDITOR_PROJECT ??
  fileURLToPath(new URL('../../../projects/default.json', import.meta.url));

const server = await startProjectServer({
  projectFile,
  port: DEFAULT_PORT,
  allowedOrigins: ['http://127.0.0.1:5173', 'http://localhost:5173'],
});
console.log(`Project server: ${server.url}`);
console.log(`Project file:   ${projectFile}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.close().then(() => process.exit(0)));
}
