# AI video editor: project description

Dec 29, 2026 · @Big Dik

## Summary

A video editor that runs on your laptop, where Claude edits the timeline live in front of you and every edit stays editable. You describe the edit in Claude Desktop, watch it appear on the timeline, then adjust it by hand.

Claude never touches the video itself. It changes a timeline file, and the editor shows that file as clips, text and music. Claude connects through MCP (Model Context Protocol) using a normal Claude Pro account, so no API key is needed.

The feature that sets it apart is style copying: give it a reel you like and your own clips, and it rebuilds that style with your footage.

It can also turn a video into an editing prompt. Upload any video, and Claude analyzes it shot by shot and drafts a prompt you can review, change and run on your own footage.

## Scope

The first usable version (MVP) is Phases 0 to 4: one prompt produces a 15-second reel from 10 clips, you adjust it by hand, and it exports to MP4.

| Stage | Included |
| --- | --- |
| MVP (Phases 0–4) | One video track, one text track, one music track; manual and Claude editing; undo; MP4 export |
| After MVP (Phases 5–7) | Scene and beat detection, transcripts, video to editing prompt, style copying, masks, photo pop-ups, flashes |
| Left out for now | Accounts, cloud hosting, mobile, multi-user editing, AI-generated video |

## How it works

Your edits and Claude’s edits use the same commands on the same project server, so neither can silently overwrite the other.

![Diagram: Every edit goes through one project server (Architecture · everything runs on your laptop except Claude itself)](images/chart-6e6b0ca75a612331.png)

+ Claude Desktop · You type the edit you want · Runs on your Pro account
+ MCP server · Thin bridge, stores nothing · Forwards each tool call
+ Editor in the browser · Live preview and timeline · You drag, trim and retype
+ Project server (highlighted) · Applies and checks edits · Undo, revision numbers
+ Media tools · FFmpeg, Remotion, Whisper · Frames, beats, export
+ Timeline file · JSON: clips, text, music · The saved project
+ Claude Desktop → MCP server
+ MCP server → Project server
+ Editor in the browser ↔ Project server
+ Project server ↔ Media tools
+ Project server → Timeline file

Video files stay on the laptop. Claude receives still frames, transcripts and beat times, never the video itself, and those do go to Claude as part of the chat.

### MCP tools

| Tool | What it does | Phase |
| --- | --- | --- |
| `add_text` | Adds one text item; proves the live link | 0 |
| `list_media` | Lists imported clips and music | 3 |
| `get_timeline` | Returns the current timeline and its revision number | 3 |
| `apply_edits` | Applies a batch of edits, all or none | 3 |
| `get_frames` | Returns stills of the clips or the edited timeline | 3 |
| `undo` | Reverts the last batch | 3 |
| `export` | Starts an MP4 render in the background | 4 |
| `check_export` | Reports render progress and the finished file | 4 |
| `analyze_media` | Returns scenes, beats and transcripts | 5 |
| `analyze_edit` | Returns a shot list with frames and measured timing for an uploaded video | 6 |
| `save_prompt` | Saves the drafted editing prompt in the project | 6 |
| `apply_style` | Applies a saved reel style to your clips | 7 |

### Stack

- **Editor:** React with Remotion for preview and rendering
- **MCP server:** TypeScript MCP SDK
- **Media:** FFmpeg for processing, Whisper running locally for transcripts
- **Live updates:** WebSocket between the project server and the editor

## Phase plan

There are eight phases, and each ends with a test that must pass before the next one starts. Tick the test when it passes.

### Phase 0: Prove the link

- Build the local project server and the thin MCP server that forwards Claude’s calls to it.
- Show the project in a bare browser page that updates live.

* [ ] **Done when:** Claude Desktop calls `add_text` and the text appears in the open browser tab within 1 second.

### Phase 1: Timeline core

- Define the JSON schema: tracks, clips, source in and out points, text and music, all in whole frames.
- Route every edit through the same commands: add, trim, split, move, delete.
- Add undo, and a revision number that rejects edits based on an outdated timeline.

* [ ] **Done when:** automated tests pass for every command and its undo.

### Phase 2: Editor UI

- Import media and create low-resolution preview copies.
- Build the Remotion player and a timeline you can drag, trim and split on.

* [ ] **Done when:** a 15-second, 10-clip reel can be made by hand and survives a restart.

### Phase 3: Agent editing

- Add `list_media`, `get_timeline`, `apply_edits`, `get_frames` and `undo`.
- Apply batches all or none, and highlight what Claude changed.

* [ ] **Done when:** one prompt produces a 10-clip reel, you move a clip, and Claude’s next edit keeps your move.

### Phase 4: Export (MVP complete)

- Render in the background with `export`, and report progress with `check_export`.

* [ ] **Done when:** the MP4 matches the preview in length, cuts and audio sync.

### Phase 5: Footage understanding

- Add scene detection, contact sheets, beat detection and transcripts, cached per file.

* [ ] **Done when:** “cut on the beat” puts every cut within 2 frames of a detected beat.

### Phase 6: Video to editing prompt

- Upload a video in the editor, then ask Claude to analyze it.
- Code measures every frame on the laptop: cuts, motion, color, brightness and audio beats.
- Claude looks at key frames from every shot, with extra frames around transitions and effects.
- Claude drafts a prompt covering structure, shot timing, transitions, text, effects, color look and music sync.
- Mark anything Claude is unsure about, so you can correct it.
- Show the prompt in the editor, where you can change it, save it and copy it into Claude to run on your clips.

* [ ] **Done when:** for a 30-second reel, the shot list catches at least 95% of the hard cuts, each within 2 frames, and running the prompt on 10 new clips gives a reel with the same structure.

### Phase 7: Copy a reel’s style

- Extract cut timing, color, text placement and layout from the Phase 6 analysis into a reusable style file.
- Add masks, photo pop-ups and flashes as reusable effects.

* [ ] **Done when:** the “365” year-in-review reel style is recreated with your own footage.

## Constraints and risks

The two biggest risks are whether the live link feels good (Phase 0) and whether Claude’s edits are any good (Phase 3).

| Constraint or risk | How the design handles it |
| --- | --- |
| Claude Desktop ends a tool call after [240 seconds](https://claude.com/docs/connectors/building) | Export runs in the background, with a separate progress tool |
| Remote connectors need a [publicly reachable server](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities) | The MCP server runs locally, set up in Claude Desktop |
| Many small calls and images use up Pro limits | `apply_edits` batches changes; frames are sent as small contact sheets; video analysis sends key frames, not every frame |
| Edits must be prompted from Claude, not from a button in the editor | Accepted for now; an in-app button would need the API |
| Claude picks weak moments or bad pacing | Move Phase 5 ahead of further UI polish, so it has better footage information |
| Preview stutters with several layers | Use low-resolution preview copies and keep the MVP to one video track |

## Open decisions

- [ ] Windows or Mac first?
- [ ] Does the MVP target vertical, landscape or both?
- [ ] Personal tool or product? Remotion’s license needs checking before any commercial use.
- [ ] What is the project called?
