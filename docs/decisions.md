# Decisions

## Made in the scaffold (change if you disagree)

- pnpm workspaces with TypeScript project references.
- TypeScript 6.0, because typescript-eslint does not support 7 yet.
- Libraries for a phase are added when that phase starts.
- The project server uses `node:http` and `ws`; no web framework is needed yet.
- `skipLibCheck` is on because the MCP SDK types expect browser globals.

## Open

- Windows or Mac first? (Assumed Windows; CI also runs on Linux.)
- Vertical, landscape or both for the MVP?
- Personal tool or product? Check Remotion's license before any commercial use.
- Project name? (`video-editor` is a placeholder.)
