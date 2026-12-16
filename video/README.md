# video

The launch promo, rendered with Remotion. Separate from the app: its own `package.json`.

## Setup, once

Needs Node 24, Python 3.12 (`python3.12`), Google Chrome (or `CHROME_PATH`) and ffmpeg. From the repo root:

```bash
(cd backend && npm ci)
(cd frontend && npm ci)
(cd video && npm ci && npm run voice:setup)
```

`voice:setup` is once per machine: a git worktree without its own `.venv` and `models/` uses the main checkout's.

## Make the video

```bash
cd video
npm run make
```

About 4 minutes. It runs record (story backend, app and headless Chrome), voice, music, timeline and render, stops at the first step that fails and names it, and stops every process it started. The first run also downloads the voice model (to `models/`), the story database and Remotion's headless shell.

In `out/`: `promo-master.mp4` (the script's `musicLevel`, 8 dB under the voice), `promo-no-music.mp4`, `promo.srt` (the captions), `cover.png` (the big figure, the question and the Buddy, inside the centre 3:4), `stills/` (the key moments, the kopi toss and the cover) and `SOUND.md` (every sound and the music, with source and licence). `npm run make` also fails, naming the shot, when a browser call in `record` hangs for 30 s. `promo.mp4` is the picture before the mix; don't post it.

## One step at a time

```bash
npm run record   # the app's shots, into public/generated/shots/, and the server's notification words
npm run voice    # every line in the script's voice; rerun after a line changes
npm run music    # the 3 shortlisted Mixkit tracks and the quieter copies that play, into public/generated/music/
npm run render   # everything in out/, from the three above
npm run voice:samples # the hook in four voices, in out/voice-samples/
npm run music:preview # after a render: a master per track, in out/music/
npm run studio   # preview and scrub
npm test
```

`script.json` is the source: what is said, what is captioned, which shot plays (and which `segment` of it), the Buddy's action, each beat's maximum length, the voice and the music (a track id from `src/timeline/pieces/music.js`, or null) and `musicLevel` (8, 11 or 14, or null). A word can be respelled in `spoken` for the voice (one word for one word); the caption keeps the real spelling.

- A timeline concern is one file in `src/timeline/pieces/`.
- A visual or audio concern is one file in `src/layers/`, stacked in `src/Promo.jsx`.
- The Buddy: its actions are in `src/timeline/pieces/actions.js`, one entry in `ACTIONS` each, a pose for every drawing. Each beat has its own spot (`SPOTS`, by shot, or the action's `spot`) and an action is told the one before (`prior`); a beat with no action of its own travels there and points (`moveTo`): it hops up to `HOP_REACH` and walks further. `ringBell` (the notifications beat) holds a bell up and rings it as each banner drops, with a `bell` sound cue; `wave` (the friends beat) waves up at the leaderboard card's top row from under it, walking over ahead of the beat. It leans on each line's last word, unless that would cover a focus area; `src/timeline/pieces/buddy.js` puts them on frames and fails the build if the Buddy or its cup would cover the captions, a beat's figure or a tap. `src/buddy/` draws it. Its wallet is the app icon's; `test/buddyIcon.test.js` fails if either changes alone. Scenes drawn in code stay inside `HOOK_BOX` (the hook, above the peek) or `SCENE_BOX` (`src/timeline/camera.js`).
- Voice and shot manifests are loaded by `src/inputs/`.
- A file added to `scripts/outputs/` runs after each render.

Sound: during each voice line the music sits `musicLevel` dB under the voice (the voice manifest's line levels taken together), comes up 4 dB between lines, and starts where the cuts fall nearest its beats. Each export is measured on the MP4 and brought to -14 LUFS, true peak at or below -1.5 dBTP. `scripts/music/analyze.py` measures a track's level and beat grid (in a throwaway venv with librosa, scipy, soundfile and matplotlib).

## Another video from this template

A streak, friends or term video is mostly new data and a new script:

1. **Story:** the student's entries in `story/seed.js`, the days in `story/server.js`. `test/story.test.js` checks the story through the real API; write its new expectations first.
2. **Script:** `script.json`, the lines, captions, shot, Buddy action and maximum length of each beat. A beat lasts its line plus 0.3 s; an app action that is longer runs up to 1 s into the next beat, then plays up to 1.5× faster. Never say an amount. The total must be 23 to 27 s (`src/timeline/pieces/beats.js`).
3. **Shots:** `scripts/record/record.mjs` drives the app and writes one manifest per shot (taps, boxes to zoom to, figures). A new shot name goes in `src/timeline/checkScript.js`, `src/timeline/pieces/shots.js`, `src/inputs/shots.js` and `scripts/timeline.mjs`.
4. **Moves:** what the camera does on each shot is in `src/timeline/pieces/zooms.js`. The bills beat's row drop is in `src/timeline/pieces/drop.js`: the recorded row, lifted out and dropped back. `countUp.js` and `cues.js` expect the segments `countUp` and `badge` (`scripts/record/segments.js`) and the shot `end-card`.
5. **Banners:** a beat with the shot `banners` draws the two notifications the recording saved to `public/generated/notifications.json`, worded by the backend's notification code (`story/notifications.js`). A text too long for two lines fails the build; their size is in `src/timeline/banner.js`.
6. **Hook, end card, cover:** `src/layers/HookLayer.jsx`, `src/scenes/`, `src/layers/EndCardLayer.jsx`, `src/cover/`.
7. **Stills:** the moments to review are in `src/review/reviewFrames.js`.

Voice and music are picked by ear (`voice:samples`, `music:preview`) and written into `script.json`.
