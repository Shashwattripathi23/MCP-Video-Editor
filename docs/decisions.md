# Decisions

## Made in the scaffold (change if you disagree)

- pnpm workspaces with TypeScript project references.
- TypeScript 6.0, because typescript-eslint does not support 7 yet.
- Libraries for a phase are added when that phase starts.
- The project server uses `node:http` and `ws`; no web framework is needed yet.
- `skipLibCheck` is on because the MCP SDK types expect browser globals.

- The picture can be 9:16, 16:9, 1:1 or 4:5; video fills the frame and is cropped.
- Clips are numbered Clip 1, 2, 3… and the reference video is kept off the timeline.
- Deleting an imported file also removes its clips from the timeline and the undo history. It
  cannot be undone.
- Clip numbers are places in the list: deleting or rearranging renumbers them, on the timeline
  too. Rearranging the list does not move anything on the timeline.
- Imports are copied into `<project>.media`: the untouched original, and a 1080p preview copy.
- Moving a clip onto another reorders the track; deleting leaves a gap until "Close gaps".

- Video layers: higher is drawn on top, and each layer holds one clip at a time. Photos are added
  over the video at the playhead. Video fills its box (cropped); photos are shown whole.

- Effects belong to a clip. Flash, zoom punch and transitions play at its start; shake lasts.
  Transitions reveal whatever is underneath, so a cross-fade needs the two clips on two layers.

- Person cut-out uses Robust Video Matting on the CPU. The model (`models/`, about 15 MB, from the
  project's GitHub releases) is GPL-3.0: fine for personal use, but it must not be shipped with a
  product. The whole file is processed once, about 10 s per second of video. Text passes behind
  people on the main layer only.

- Beats are found by our own analysis of the music (onset strength, one steady tempo), so no
  extra library is needed. Music that changes tempo will be less accurate, so
  every sharp sound (hits) and sudden rises in bass (drops) are marked too. "Cut on beat" moves
  each main-layer cut to the beat nearest to where the clip already ends.

- "Frame" sets which part of a cropped video stays in view; X and Y move the whole clip. Volume
  only goes down from the recorded level.

- Sound effects are the CC0 files in `assets/sounds` (see `SOURCES.md` there). Effects sit on
  layers above the song in the music track, so they can play over it.

## Quality requirement for export (Phase 4)

The final result must not lose quality.

- Export reads the originals, never the preview copies.
- H.264 at CRF 16 from lossless frames, AAC at 320 kbps, BT.709 color.
- Size follows the sharpest video (photos do not raise it): 1080p, 1440p or 4K. It is never below 1080p.
- Footage above 45 fps doubles the output to 60 fps.
- HDR footage is converted to standard color; the output is not HDR. Untested with real HDR.
- The first export downloads Chrome Headless Shell (about 130 MB) if it is missing.
- Files land in `<project>.exports`.

## Open

- Windows or Mac first? (Assumed Windows; CI also runs on Linux.)
- Personal tool or product? Check Remotion's license before any commercial use.
- Project name? (`video-editor` is a placeholder.)
