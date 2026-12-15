// The Buddy track: one pose per video frame. What it looks like drawn is
// src/buddy/; this says where it stands and what it is doing.
import { cameraAt, CAPTION_BAND, HOOK_BOX, onPhone, SCENE_BOX, through } from '../camera.js';
import { ACTIONS, boxOf, DRAWINGS, drawingFrom, moveTo, REST_SPOT, stand } from './actions.js';
import { COUNT_UP_BOX } from './countUp.js';
import { RIPPLE_FRAMES, RIPPLE_RADIUS } from './taps.js';


// How far the loudest syllable lifts it, in canvas pixels.
export const BOUNCE = 14;
// A blink lasts two drawings, and comes this many drawings after the last.
const BLINK_DRAWINGS = 2;
const BLINK_GAPS = [34, 27, 41];
const FIRST_BLINK = 18;

const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// The period sheet's pill and its Allowance line, from the tap that shows them.
function sheetAreas(manifests, { shots = [], zooms = [], taps = [] }) {
  return shots
    .filter((shot) => shot.shot === 'period-sheet')
    .flatMap(({ beatId, shot, startFrame, endFrame }) => {
      const manifest = manifests[shot];
      const from = taps.find((t) => t.beatId === beatId && t.target === 'Allowance')?.frame ?? startFrame;
      return [
        ['pill', 'the pill'],
        ['allowanceLine', 'the Allowance line'],
      ].map(([key, name]) => {
        const at = manifest.boxes?.[key];
        if (!at) throw new Error(`shot "${shot}" has no box "${key}": run npm run record`);
        const box = (on) => {
          const view = cameraAt(zooms, on);
          const topLeft = through(view, onPhone(manifest, at));
          const bottomRight = through(view, onPhone(manifest, { x: at.x + at.width, y: at.y + at.height }));
          return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
        };
        return { beatId, name, from, to: endFrame, box };
      });
    });
}

// What each beat is about, and the frames it is: the hook's or end card's scene,
// the box a zoom has pushed in on until the camera moves off, the count-up, a
// card, and each tap's ripple.
function focusAreas(manifests, timeline) {
  const { beats, shots = [], zooms = [], countUp, cards = [], taps = [] } = timeline;
  const scenes = beats
    .filter((beat) => beat.shot === 'hook' || beat.shot === 'end-card')
    .map(({ id, shot, showFrom, showTo }) => ({
      beatId: id,
      name: `the ${shot}`,
      from: showFrom,
      to: showTo,
      box: () => (shot === 'hook' ? HOOK_BOX : SCENE_BOX),
    }));
  const zoomed = zooms.flatMap(({ beatId, shot, target, view, endFrame }, i) => {
    if (!target) return [];
    const manifest = manifests[shot];
    const box = manifest.boxes[target];
    const topLeft = through(view, onPhone(manifest, box));
    const bottomRight = through(view, onPhone(manifest, { x: box.x + box.width, y: box.y + box.height }));
    const playing = shots.find((s) => s.beatId === beatId && s.shot === shot);
    return {
      beatId,
      name: `the zoom target "${target}"`,
      from: endFrame,
      to: Math.min(zooms[i + 1]?.startFrame ?? Infinity, playing.endFrame),
      box: () => ({ left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y }),
    };
  });
  const counted = countUp ? [{ beatId: countUp.beatId, name: 'the count-up', from: countUp.startFrame, to: countUp.endFrame, box: () => COUNT_UP_BOX }] : [];
  const carded = cards.map(({ beatId, at, startFrame, endFrame }) => ({
    beatId,
    name: 'the leaderboard card',
    from: startFrame,
    to: endFrame,
    box: () => ({ left: at.left, top: at.top, right: at.left + at.width, bottom: at.top + at.height }),
  }));
  const tapped = taps.map(({ beatId, frame, x, y, target }) => ({
    beatId,
    name: `the tap on "${target}"`,
    from: frame,
    to: frame + RIPPLE_FRAMES,
    box: (on) => {
      const at = through(cameraAt(zooms, on), { x, y });
      return { left: at.x - RIPPLE_RADIUS, right: at.x + RIPPLE_RADIUS, top: at.y - RIPPLE_RADIUS, bottom: at.y + RIPPLE_RADIUS };
    },
  }));
  return [...scenes, ...zoomed, ...counted, ...carded, ...tapped, ...sheetAreas(manifests, timeline)];
}

// Refused if the Buddy, at the top of its bounce, or its cup would cover the
// captions or what a beat is about on any frame.
function checkPlaces(poses, areas, beats) {
  const captions = { name: 'the captions', from: 0, to: Infinity, box: () => CAPTION_BAND };
  poses.forEach((pose, frame) => {
    const box = boxOf(pose);
    const drawn = [{ what: 'the Buddy', box: { ...box, top: box.top - pose.bounce } }];
    const { cup } = pose;
    if (cup) {
      const half = cup.size / 2;
      drawn.push({ what: "the Buddy's cup", box: { left: cup.x - half, right: cup.x + half, top: cup.y - half, bottom: cup.y + half } });
    }
    for (const area of [captions, ...areas]) {
      if (frame < area.from || frame >= area.to) continue;
      // The cup is thrown at the button its tap is on.
      const hit = drawn.find((d) => !(d.what !== 'the Buddy' && area.name.startsWith('the tap')) && overlaps(d.box, area.box(frame)));
      if (!hit) continue;
      const beatId = area.beatId ?? beats.find((b) => frame >= b.showFrom && frame < b.showTo)?.id;
      throw new Error(`beat "${beatId}": ${hit.what} would cover ${area.name} on frame ${frame}`);
    }
  });
}

// The frames each line is spoken on, its loudness there, and its first and last
// words'.
function voiceLines(voice, beats, fps) {
  if (!voice) return [];
  return beats.map((beat) => {
    const line = voice.lines[beat.id];
    if (!Array.isArray(line.loudness)) throw new Error(`beat "${beat.id}" has a voice line with no loudness: run npm run voice`);
    const { startFrame, endFrame } = beat.voice;
    // The captions piece has checked the words.
    const at = (seconds) => startFrame + Math.round(seconds * fps);
    const span = ({ start, end }) => [at(start), at(end)];
    return { startFrame, endFrame, loudness: line.loudness, firstWord: span(line.words[0]), lastWord: span(line.words.at(-1)) };
  });
}

// The mouth on a frame: the line's loudness where the frame's drawing began, so
// it holds through the drawing, and shut outside the lines.
function mouthAt(lines, frame, drawnFrom) {
  const line = lines.find((l) => frame >= l.startFrame && frame < l.endFrame);
  return line && drawnFrom >= line.startFrame ? (line.loudness[drawnFrom - line.startFrame] ?? 0) : 0;
}

// Leans toward the middle, where the focus is, on each line's last word, if it
// is standing.
const LEAN = 7;
function lean(poses, starts, lines) {
  starts.forEach((from, tick) => {
    if (!lines.some(({ lastWord: [a, b] }) => from >= a && from < b)) return;
    for (let frame = from; frame < Math.min(starts[tick + 1] ?? poses.length, poses.length); frame += 1) {
      const pose = poses[frame];
      if (['walking', 'stage', 'brows', 'cup'].some((busy) => pose[busy])) continue;
      pose.lean = pose.x >= 540 ? -LEAN : LEAN;
    }
  });
}

// Marks blinks on the poses, a drawing at a time: now and then, only while it
// stands still, and never in a line's first word.
function blink(poses, starts, lines) {
  const free = (frame) =>
    ['walking', 'stage', 'brows', 'cup'].every((busy) => !poses[frame][busy]) &&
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

  // Each beat's action, and the drawing it takes over on. With nothing recorded
  // there is nothing to act on or move about for.
  let prior = REST_SPOT;
  const acts = beats.map((beat) => {
    if (!manifests) return { action: 'stand', from: drawingFrom(beat.showFrom, fps), at: () => stand() };
    const context = { beat, fps, timeline, prior };
    const own = ACTIONS[beat.buddy]?.(context);
    const act = { ...(own ?? moveTo(context)), action: own ? beat.buddy : 'stand' };
    prior = act.spot;
    return act;
  });

  // The first video frame of each drawing.
  const starts = Array.from({ length: Math.ceil((durationInFrames * DRAWINGS) / fps) }, (_, tick) => Math.ceil((tick * fps) / DRAWINGS));
  const poses = [];
  starts.forEach((from, tick) => {
    const act = acts.findLast((a) => a.from <= tick);
    const drawing = tick - act.from;
    const pose = act.at(drawing);
    for (let frame = from; frame < Math.min(starts[tick + 1] ?? durationInFrames, durationInFrames); frame += 1) {
      const mouth = mouthAt(lines, frame, from);
      poses[frame] = { ...pose, action: act.action, drawing, mouth, bounce: mouth * BOUNCE, blink: false };
    }
  });
  lean(poses, starts, lines);
  blink(poses, starts, lines);
  checkPlaces(poses, focusAreas(manifests, timeline), beats);
  return { buddy: poses };
}
