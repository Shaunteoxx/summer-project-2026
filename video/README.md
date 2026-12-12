# video

The launch promo, rendered with Remotion. Separate from the app: its own `package.json`.

```bash
npm install
npm run voice:setup   # once: Kokoro in .venv/ (needs python3.12)
npm run voice:samples # the hook in four voices, in out/voice-samples/
npm run voice         # every line in the script's voice; rerun after a line changes
npm run record   # the app's three shots, into public/generated/shots/ (needs npm ci in backend/ and frontend/, Chrome and ffmpeg)
npm run music    # the 3 shortlisted Mixkit tracks, into public/generated/music/
npm run render   # out/promo-master.mp4, out/promo-no-music.mp4, out/SOUND.md and out/stills/
npm run music:preview # after a render: a master per track, in out/music/
npm run studio   # preview and scrub
npm test
```

`script.json` is the source: what is said, what is captioned, which shot plays, each beat's length bounds, the voice and the music (a track id from `src/timeline/pieces/music.js`, or null). A word can be respelled in `spoken` for the voice (one word for one word); the caption keeps the real spelling.

The first `npm run voice` downloads the model to `models/`.

- A timeline concern is one file in `src/timeline/pieces/`.
- A visual or audio concern is one file in `src/layers/`, stacked in `src/Promo.jsx`.
- Voice and shot manifests are loaded by `src/inputs/`.
- A file added to `scripts/outputs/` runs after each render.

Sound: the music sits 12 dB under the effects and dips 10 dB under each voice line, and starts where the cuts fall nearest its beats. Each export is measured on the MP4 and brought to -14 LUFS, true peak at or below -1.5 dBTP. `scripts/music/analyze.py` measures a track's level and beat grid (in a throwaway venv with librosa, scipy, soundfile and matplotlib).
