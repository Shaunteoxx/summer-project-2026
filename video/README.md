# video

The launch promo, rendered with Remotion. Separate from the app: its own `package.json`.

```bash
npm install
npm run voice:setup   # once: Kokoro in .venv/ (needs python3.12)
npm run voice:samples # the hook in four voices, in out/voice-samples/
npm run voice         # every line in the script's voice; rerun after a line changes
npm run record   # the app's three shots, into public/generated/shots/ (needs npm ci in backend/ and frontend/, Chrome and ffmpeg)
npm run render   # out/promo.mp4 and out/stills/
npm run studio   # preview and scrub
npm test
```

`script.json` is the source: what is said, what is captioned, which shot plays, each beat's length bounds and the voice. A word can be respelled in `spoken` for the voice (one word for one word); the caption keeps the real spelling.

The first `npm run voice` downloads the model to `models/`.

- A timeline concern is one file in `src/timeline/pieces/`.
- A visual or audio concern is one file in `src/layers/`, stacked in `src/Promo.jsx`.
- Voice and shot manifests are loaded by `src/inputs/`.
- A file added to `scripts/outputs/` runs after each render.
