# Architecture

```
Claude Desktop -> mcp-server -> project-server <-> editor (WebSocket)
                                 |        |
                            timeline    media tools
                             (JSON)     (FFmpeg, Remotion, Whisper)
```

## Layout

| Path                  | Responsibility                       | May depend on              |
| --------------------- | ------------------------------------ | -------------------------- |
| `packages/timeline`   | Schema, commands, undo, revisions    | nothing                    |
| `packages/protocol`   | Wire messages and MCP tool contracts | timeline                   |
| `packages/media`      | FFmpeg and Whisper wrappers          | timeline                   |
| `packages/render`     | Remotion composition                 | timeline                   |
| `apps/project-server` | The only writer of the project file  | all packages               |
| `apps/mcp-server`     | Stateless bridge for Claude          | protocol, timeline         |
| `apps/editor`         | Browser UI                           | protocol, render, timeline |

## Rules

1. Every edit, from Claude or from you, is a `timeline` command applied by the project server.
2. Edits carry the revision they were based on; outdated ones are rejected.
3. Batches apply all or none.
4. Times are whole frames.
5. The MCP server stores nothing and logs only to stderr (stdout carries the protocol).
6. Servers listen on 127.0.0.1 only. Video files never leave the machine; still frames,
   transcripts and beat times do go to Claude as part of the chat.

## Timeline

A project file holds the `timeline` (video, text and music tracks) and an `undoStack`.

- Commands: `add`, `trim`, `split`, `move`, `delete` (see `packages/timeline/src/schema.ts`).
- A batch is all or none, makes one revision and is one undo step. The last 100 can be undone.
- Undo restores the tracks but still raises the revision, so older edits stay rejected.
- Video and music clips may not overlap; text may.
- `add_text` is the one edit without a base revision: it only appends.

The project server takes batches at `POST /api/edits` and undo at `POST /api/undo`.
