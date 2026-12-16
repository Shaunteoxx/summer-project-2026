// The Buddy track: one pose per video frame. What it looks like drawn is
// src/buddy/; this says where it stands and what it is doing.
import { bannerBoxes } from '../banner.js';
import { cameraAt, CAPTION_BAND, HOOK_BOX, onPhone, SAFE, SCENE_BOX, through } from '../camera.js';
import { END_TITLE_BOX } from '../endCard.js';
import { ACTIONS, boxOf, DRAWINGS, drawingFrom, moveTo, REST_SPOT, stand } from './actions.js';
import { COUNT_UP_BOX } from './countUp.js';
import { flyingAt } from './flyingCards.js';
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
// the box a zoom has pushed in on until the beat ends (the camera leaves for the
// next beat ahead of it) or zooms again within the beat, the count-up, a
// card, the banners, the row that drops in, the line under a new badge, the
// period sheet's pill and Allowance line, and each tap's ripple.
export function focusAreas(manifests, timeline) {
  const { beats, shots = [], zooms = [], countUp, cards = [], banners = [], drops = [], taps = [], flyingCards = [], kinetic = [] } = timeline;
  // A clip box of a recording on the canvas, as a view shows it.
  const shown = (manifest, box, view) => {
    const topLeft = through(view, onPhone(manifest, box));
    const bottomRight = through(view, onPhone(manifest, { x: box.x + box.width, y: box.y + box.height }));
    return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
  };
  const scenes = beats
    .filter((beat) => beat.shot === 'hook' || beat.shot === 'end-card')
    .map(({ id, shot, showFrom, showTo }) => ({
      beatId: id,
      name: `the ${shot}`,
      from: showFrom,
      to: showTo,
      // The end card's tile is where the Buddy lands: only its title is kept clear.
      box: () => (shot === 'hook' ? HOOK_BOX : END_TITLE_BOX),
    }));
  const zoomed = zooms.flatMap(({ beatId, shot, target, view, endFrame }, i) => {
    if (!target) return [];
    const manifest = manifests[shot];
    const box = shown(manifest, manifest.boxes[target], view);
    const playing = shots.find((s) => s.beatId === beatId && s.shot === shot);
    return {
      beatId,
      name: `the zoom target "${target}"`,
      from: endFrame,
      to: zooms[i + 1]?.beatId === beatId ? zooms[i + 1].startFrame : playing.endFrame,
      box: () => box,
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
  const boxes = bannerBoxes(banners);
  const bannered = banners.map(({ beatId, time, startFrame, endFrame }, i) => ({
    beatId,
    name: `the ${time} banner`,
    from: startFrame,
    to: endFrame,
    box: () => boxes[i],
  }));
  // The row's whole fall, down into its place, for as long as its beat shows it.
  const dropped = drops.map(({ beatId, shot, box, lift, startFrame, endFrame }) => {
    const { view } = zooms.find((z) => z.beatId === beatId && z.shot === shot);
    const landed = shown(manifests[shot], box, view);
    const { top } = shown(manifests[shot], { ...box, y: box.y - lift }, view);
    return { beatId, name: 'the Phone plan row', from: startFrame, to: endFrame, box: () => ({ ...landed, top }) };
  });
  // The friends beat opens on the new badge, with the line under it: followed as
  // the camera pushes in.
  const badged = shots
    .filter((s) => s.segment === 'badge' && cards.some((c) => c.beatId === s.beatId) && manifests[s.shot].boxes.remainingLine)
    .map(({ beatId, shot, startFrame, endFrame }) => ({
      beatId,
      name: 'the "left to spend today" line',
      from: startFrame,
      to: endFrame,
      box: (on) => shown(manifests[shot], manifests[shot].boxes.remainingLine, cameraAt(zooms, on)),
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
  const flown = flyingCards.map((card) => ({
    beatId: card.beatId,
    name: 'the flying card',
    from: card.startFrame,
    to: card.endFrame,
    box: (on) => {
      const at = flyingAt(card, on);
      return { left: at.left, top: at.top, right: at.left + at.width, bottom: at.top + at.height };
    },
  }));
  const worded = kinetic.map(({ beatId, text, startFrame, endFrame, box }) => ({
    beatId,
    name: `the word "${text}"`,
    from: startFrame,
    to: endFrame,
    box: () => box,
  }));
  return [...scenes, ...flown, ...worded, ...dropped, ...zoomed, ...counted, ...carded, ...bannered, ...badged, ...tapped, ...sheetAreas(manifests, timeline)];
}

// What the Buddy draws on a frame: itself at the top of its bounce, and its cup.
export function drawnBoxes(pose) {
  const box = boxOf(pose);
  const drawn = [{ what: 'the Buddy', box: { ...box, top: box.top - pose.bounce } }];
  const { cup } = pose;
  if (cup) {
    const half = cup.size / 2;
    drawn.push({ what: "the Buddy's cup", box: { left: cup.x - half, right: cup.x + half, top: cup.y - half, bottom: cup.y + half } });
  }
  return drawn;
}

const insideSafe = (box) => box.left >= SAFE.left && box.right <= SAFE.right && box.top >= SAFE.top && box.bottom <= SAFE.bottom;

// Refused if the Buddy, at the top of its bounce and as far as it stretches,
// leaves the safe area, or if it or its cup would cover the captions or what a
// beat is about, on any frame.
function checkPlaces(poses, areas, beats) {
  const captions = { name: 'the captions', from: 0, to: Infinity, box: () => CAPTION_BAND };
  const beatOn = (frame) => beats.find((b) => frame >= b.showFrom && frame < b.showTo)?.id;
  poses.forEach((pose, frame) => {
    const drawn = drawnBoxes(pose);
    if (!insideSafe(drawn[0].box)) throw new Error(`beat "${beatOn(frame)}": the Buddy would leave the safe area on frame ${frame}`);
    for (const area of [captions, ...areas]) {
      if (frame < area.from || frame >= area.to) continue;
      // The cup is thrown at the button its tap is on.
      const hit = drawn.find((d) => !(d.what !== 'the Buddy' && area.name.startsWith('the tap')) && overlaps(d.box, area.box(frame)));
      if (!hit) continue;
      const beatId = area.beatId ?? beatOn(frame);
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
// is standing and leaning covers nothing.
const LEAN = 7;
function lean(poses, starts, lines, areas) {
  starts.forEach((from, tick) => {
    if (!lines.some(({ lastWord: [a, b] }) => from >= a && from < b)) return;
    for (let frame = from; frame < Math.min(starts[tick + 1] ?? poses.length, poses.length); frame += 1) {
      const pose = poses[frame];
      if (['walking', 'stage', 'brows', 'cup', 'pull'].some((busy) => pose[busy])) continue;
      const leant = { ...pose, lean: pose.x >= 540 ? -LEAN : LEAN };
      const box = boxOf(leant);
      const drawn = { ...box, top: box.top - pose.bounce };
      if (areas.some((area) => frame >= area.from && frame < area.to && overlaps(drawn, area.box(frame)))) continue;
      pose.lean = leant.lean;
    }
  });
}

// Marks blinks on the poses, a drawing at a time: now and then, only while it
// stands still, and never in a line's first word.
function blink(poses, starts, lines) {
  const free = (frame) =>
    ['walking', 'stage', 'brows', 'cup', 'pull'].every((busy) => !poses[frame][busy]) &&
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
  let previous;
  const acts = beats.map((beat) => {
    if (!manifests) return { action: 'stand', from: drawingFrom(beat.showFrom, fps), at: () => stand() };
    const context = { beat, fps, timeline, prior, previous };
    const own = ACTIONS[beat.buddy]?.(context);
    const act = { ...(own ?? moveTo(context)), action: own ? beat.buddy : 'stand' };
    prior = act.spot;
    previous = act;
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
  const areas = manifests ? focusAreas(manifests, timeline) : [];
  lean(poses, starts, lines, areas);
  blink(poses, starts, lines);
  checkPlaces(poses, areas, beats);
  return { buddy: poses };
}
