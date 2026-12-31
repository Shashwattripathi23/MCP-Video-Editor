import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT } from '@video-editor/protocol';
import { startProjectServer } from './server.js';

const projectFile =
  process.env.VIDEO_EDITOR_PROJECT ??
  fileURLToPath(new URL('../../../projects/default.json', import.meta.url));

const editorPort = Number(process.env.VIDEO_EDITOR_UI_PORT ?? 5173);
const server = await startProjectServer({
  projectFile,
  port: Number(process.env.VIDEO_EDITOR_PORT ?? DEFAULT_PORT),
  allowedOrigins: [`http://127.0.0.1:${editorPort}`, `http://localhost:${editorPort}`],
});
console.log(`Project server: ${server.url}`);
console.log(`Project file:   ${projectFile}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.close().then(() => process.exit(0)));
}
