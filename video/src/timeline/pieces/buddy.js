// The Buddy track: one pose per video frame. What it looks like drawn is
// src/buddy/; this says where it stands and what it is doing.
import { REST_BOX } from '../../buddy/art.js';
import { CAPTION_BAND, onPhone, SAFE, SCENE_BOX, through } from '../camera.js';
import { COUNT_UP_BOX } from './countUp.js';

// It moves in steps, at this many drawings a second.
const DRAWINGS = 12;
export const REST_WIDTH = 320;
// Beside the phone's lower right corner: the captions are below, and the figures
// a zoom centres, and the money line before its zoom, are all clear of it.
const REST_SPOT = { x: SAFE.right - REST_WIDTH / 2, y: CAPTION_BAND.top - 5, width: REST_WIDTH };
// How far the loudest syllable lifts it, in canvas pixels.
const BOUNCE = 14;
// A blink lasts two drawings, and comes this many drawings after the last.
const BLINK_DRAWINGS = 2;
const BLINK_GAPS = [34, 27, 41];
const FIRST_BLINK = 18;

// The actions drawn so far. Each places the Buddy for one of its drawings:
// { x, y, width, walking }. A beat whose action isn't here yet stands.
const ACTIONS = {
  stand: () => ({ ...REST_SPOT, walking: false }),
};

const boxOf = ({ x, y, width }) => {
  const height = (width * REST_BOX.height) / REST_BOX.width;
  return { left: x - width / 2, right: x + width / 2, top: y - height, bottom: y };
};

const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// What each beat is about: the hook's or end card's scene, the boxes its camera
// zooms to, the count-up, and a card.
function focusBoxes(manifests, { beats, zooms = [], countUp, cards = [] }) {
  const scenes = beats
    .filter((beat) => beat.shot === 'hook' || beat.shot === 'end-card')
    .map((beat) => ({ beatId: beat.id, name: `the ${beat.shot}`, ...SCENE_BOX }));
  const zoomed = zooms
    .filter((zoom) => zoom.target)
    .map(({ beatId, shot, target, view }) => {
      const manifest = manifests[shot];
      const box = manifest.boxes[target];
      const topLeft = through(view, onPhone(manifest, box));
      const bottomRight = through(view, onPhone(manifest, { x: box.x + box.width, y: box.y + box.height }));
      return { beatId, name: `the zoom target "${target}"`, left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
    });
  const counted = countUp ? [{ beatId: countUp.beatId, name: 'the count-up', ...COUNT_UP_BOX }] : [];
  const carded = cards.map(({ beatId, at }) => ({
    beatId,
    name: 'the leaderboard card',
    left: at.left,
    top: at.top,
    right: at.left + at.width,
    bottom: at.top + at.height,
  }));
  return [...scenes, ...zoomed, ...counted, ...carded];
}

// Refused if the Buddy standing in a beat would cover the captions or the figure.
function checkPlace(beatId, spot, focus) {
  const box = boxOf(spot);
  const covered = [{ name: 'the captions', ...CAPTION_BAND }, ...focus.filter((f) => f.beatId === beatId)].find((area) =>
    overlaps(box, area),
  );
  if (covered) throw new Error(`beat "${beatId}": the Buddy would cover ${covered.name}`);
}

// The frames each line is spoken on, its loudness there, and its first word's.
function voiceLines(voice, beats, fps) {
  if (!voice) return [];
  return beats.map((beat) => {
    const line = voice.lines[beat.id];
    if (!Array.isArray(line.loudness)) throw new Error(`beat "${beat.id}" has a voice line with no loudness: run npm run voice`);
    const { startFrame, endFrame } = beat.voice;
    // The captions piece has checked the words.
    const word = line.words[0];
    const at = (seconds) => startFrame + Math.round(seconds * fps);
    return { startFrame, endFrame, loudness: line.loudness, firstWord: [at(word.start), at(word.end)] };
  });
}

// The mouth on a frame: the line's loudness where the frame's drawing began, so
// it holds through the drawing, and shut outside the lines.
function mouthAt(lines, frame, drawnFrom) {
  const line = lines.find((l) => frame >= l.startFrame && frame < l.endFrame);
  return line && drawnFrom >= line.startFrame ? (line.loudness[drawnFrom - line.startFrame] ?? 0) : 0;
}

// Marks blinks on the poses, a drawing at a time: now and then, only while it
// stands still, and never in a line's first word.
function blink(poses, starts, lines) {
  const free = (frame) =>
    poses[frame].action === 'stand' &&
    !poses[frame].walking &&
    !lines.some(({ firstWord: [from, to] }) => frame >= from && frame < to);
  let due = FIRST_BLINK;
  let count = 0;
  for (let tick = FIRST_BLINK; tick + BLINK_DRAWINGS < starts.length; tick += 1) {
    if (tick < due) continue;
    const from = starts[tick];
    const to = starts[tick + BLINK_DRAWINGS];
    const frames = Array.from({ length: to - from }, (_, i) => from + i);
    if (!frames.every(free)) continue;
    for (const frame of frames) poses[frame].blink = true;
    due = tick + BLINK_GAPS[count++ % BLINK_GAPS.length];
  }
}

export function buddy(inputs, timeline) {
  const { voice, shots: manifests } = inputs;
  const { fps, beats, durationInFrames } = timeline;
  const lines = voiceLines(voice, beats, fps);
  const focus = focusBoxes(manifests, timeline);
  for (const beat of beats) checkPlace(beat.id, REST_SPOT, focus);

  // The first video frame of each drawing.
  const starts = Array.from({ length: Math.ceil((durationInFrames * DRAWINGS) / fps) }, (_, tick) => Math.ceil((tick * fps) / DRAWINGS));
  const poses = [];
  let current = null;
  let first = 0;
  starts.forEach((from, tick) => {
    // An action changes with the beat's visuals, on the next drawing.
    const beat = beats.find((b) => from >= b.showFrom && from < b.showTo) ?? beats.at(-1);
    if (beat !== current) [current, first] = [beat, tick];
    const action = ACTIONS[beat.buddy] ? beat.buddy : 'stand';
    const drawing = tick - first;
    const spot = ACTIONS[action]({ beat, drawing });
    for (let frame = from; frame < Math.min(starts[tick + 1] ?? durationInFrames, durationInFrames); frame += 1) {
      const mouth = mouthAt(lines, frame, from);
      poses[frame] = { ...spot, action, drawing, mouth, bounce: mouth * BOUNCE, blink: false };
    }
  });
  blink(poses, starts, lines);
  return { buddy: poses };
}
