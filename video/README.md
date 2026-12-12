# video

The launch promo, rendered with Remotion. Separate from the app: its own `package.json`.

```bash
npm install
npm run record   # the app's three shots, into public/generated/shots/ (needs npm ci in backend/ and frontend/, Chrome and ffmpeg)
npm run render   # out/promo.mp4 and out/stills/
npm run studio   # preview and scrub
npm test
```

`script.json` is the source: what is said, what is captioned, which shot plays, and each beat's length bounds.

- A timeline concern is one file in `src/timeline/pieces/`.
- A visual or audio concern is one file in `src/layers/`, stacked in `src/Promo.jsx`.
- Voice and shot manifests are loaded by `src/inputs/`.
- A file added to `scripts/outputs/` runs after each render.
