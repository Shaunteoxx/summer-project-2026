import { SAFE } from '../camera.js';
import { drawnBoxes, focusAreas } from './buddy.js';

// A word is drawn this big, bold; its box is worked out from the letters.
export const KINETIC_SIZE = 150;
const LETTER = 0.58;
// Where a word can sit, tried in turn, top first, centred and then to each side.
const ROWS = [SAFE.top + 20, 430, 600, 775];
const ALIGNS = ['centre', 'left', 'right'];
// The word appears a touch before it is said, and stays a moment after.
const LEAD = 2;
const TAIL = 16;
const STOP_WORDS = /[?.,:;!…"“”]/g;
const OVERLAPS = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// Placed after the Buddy, which it must stay clear of on every frame.
// One or two key words of a line, as big type beside the phone, timed to the
// word in the voice. Only a run of the beat's own caption words, never a figure.
export function kinetic(inputs, timeline) {
  const { script, voice, shots: manifests } = inputs;
  if (!voice) return { kinetic: [] };
  const areas = focusAreas(manifests ?? {}, timeline);
  const words = script.beats.flatMap((scripted) => {
    if (scripted.kinetic === undefined) return [];
    const beat = timeline.beats.find((b) => b.id === scripted.id);
    const refuse = (why) => {
      throw new Error(`beat "${scripted.id}": its kinetic type "${scripted.kinetic}" ${why}`);
    };
    const run = String(scripted.kinetic).trim().split(/\s+/);
    if (run.length > 2 || /[\d$%]/.test(scripted.kinetic)) refuse('must be one or two words and never a figure');
    const caption = scripted.caption.split(/\s+/).map((w) => w.replace(STOP_WORDS, '').toLowerCase());
    const first = caption.findIndex((_, i) => run.every((w, j) => caption[i + j] === w.toLowerCase()));
    if (first < 0) refuse('is not a run of its own caption words');
    const timing = voice.lines[scripted.id].words;
    const frameAt = (seconds) => beat.voice.startFrame + Math.round(seconds * timeline.fps);
    const startFrame = frameAt(timing[first].start) - LEAD;
    const endFrame = Math.min(beat.endFrame, frameAt(timing[first + run.length - 1].end) + TAIL);
    // Shrunk to fit the safe area's width, if the word is long.
    const size = Math.min(KINETIC_SIZE, Math.floor((SAFE.right - SAFE.left - 64) / (scripted.kinetic.length * LETTER)));
    const width = scripted.kinetic.length * size * LETTER;
    const place = ([top, align]) => {
      const left = align === 'left' ? SAFE.left : align === 'right' ? SAFE.right - width : (SAFE.left + SAFE.right - width) / 2;
      return { left, right: left + width, top, bottom: top + size * 1.1, align };
    };
    const clear = (box) =>
      (timeline.buddy ?? []).slice(startFrame, endFrame + 1).every((pose) => drawnBoxes(pose).every((d) => !OVERLAPS(box, d.box))) &&
      areas.every((area) => {
        if (area.to < startFrame || area.from > endFrame) return true;
        for (let f = Math.max(startFrame, area.from); f <= Math.min(endFrame, area.to); f += 1) {
          if (OVERLAPS(box, area.box(f))) return false;
        }
        return true;
      });
    const box = ROWS.flatMap((top) => ALIGNS.map((align) => [top, align])).map(place).find(clear);
    if (!box) refuse('has no clear place: it would cover a figure or a card, or the Buddy would cover it');
    const { align, ...area } = box;
    return { beatId: scripted.id, text: scripted.kinetic, startFrame, endFrame, box: area, align, size };
  });
  return { kinetic: words };
}
