# Video Editor (working title)

A local video editor where Claude edits the timeline live and every edit stays editable.

**Status:** Phase 0 (live link) built; waiting for the test from Claude Desktop.

## Requirements

- Node.js 24 or newer
- pnpm (`corepack enable`)
- FFmpeg on `PATH` (from Phase 2)
- Whisper, running locally (from Phase 5)

## Commands

| Command        | What it does                                                               |
| -------------- | -------------------------------------------------------------------------- |
| `pnpm install` | Install dependencies                                                       |
| `pnpm check`   | Format check, lint, typecheck and tests                                    |
| `pnpm build`   | Build every package and the editor                                         |
| `pnpm dev`     | Build, then run the project server and the editor at http://127.0.0.1:5173 |

## Docs

- [Connect Claude Desktop](docs/claude-desktop.md)
- [Project description](docs/project-description.md)
- [Architecture](docs/architecture.md)
- [Phase plan](docs/phases.md)
- [Decisions](docs/decisions.md)
