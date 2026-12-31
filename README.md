# Video Editor (working title)

A local video editor where Claude edits the timeline live and every edit stays editable.

**Status:** Phases 0 to 2 passed. Phase 4 (export) is built and waiting for your test; it was done before Phase 3 (agent editing).

## Requirements

- Node.js 24 or newer
- pnpm (`corepack enable`)
- FFmpeg on `PATH` (`winget install --id Gyan.FFmpeg -e`, then open a new terminal)
- Whisper, running locally (from Phase 5)
- For "cut out person": save `rvm_mobilenetv3_fp32.onnx` from the
  [RobustVideoMatting releases](https://github.com/PeterL1n/RobustVideoMatting/releases/tag/v1.0.0) in `models/` (GPL-3.0)

## Commands

| Command                                | What it does                                                               |
| -------------------------------------- | -------------------------------------------------------------------------- |
| `pnpm install`                         | Install dependencies                                                       |
| `pnpm check`                           | Format check, lint, typecheck and tests                                    |
| `pnpm build`                           | Build every package and the editor                                         |
| `VIDEO_EDITOR_RENDER_TEST=1 pnpm test` | Also run a real export (bash syntax)                                       |
| `pnpm dev`                             | Build, then run the project server and the editor at http://127.0.0.1:5173 |

## Docs

- [Connect Claude Desktop](docs/claude-desktop.md)
- [Project description](docs/project-description.md)
- [Architecture](docs/architecture.md)
- [Phase plan](docs/phases.md)
- [Decisions](docs/decisions.md)
