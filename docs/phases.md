# Phase plan

A phase starts only after the previous phase's test passes.

| Phase | Goal                    | Done when                                                                    | Status                   |
| ----- | ----------------------- | ---------------------------------------------------------------------------- | ------------------------ |
| 0     | Prove the link          | `add_text` from Claude Desktop shows in the browser within 1 second          | Passed                   |
| 1     | Timeline core           | Automated tests pass for every command and its undo                          | Passed                   |
| 2     | Editor UI               | A 15-second, 10-clip reel made by hand survives a restart                    | Passed                   |
| 3     | Agent editing           | One prompt makes a 10-clip reel; your moved clip survives Claude's next edit | Not started              |
| 4     | Export (MVP)            | The MP4 matches the preview in length, cuts and audio sync                   | Built; your test pending |
| 5     | Footage understanding   | "Cut on the beat" puts every cut within 2 frames of a beat                   | Not started              |
| 6     | Video to editing prompt | 95% of hard cuts caught within 2 frames; the prompt reproduces the structure | Not started              |
| 7     | Style copying           | The "365" reel style is recreated with your footage                          | Not started              |

Details are in the [project description](project-description.md).
