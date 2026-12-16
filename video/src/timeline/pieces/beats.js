import { drawingFrom, frameOfDrawing } from '../fps.js';

const MIN_SECONDS = 23;
const MAX_SECONDS = 27;
// Silence around a voice line, so it doesn't start or end on a cut.
const VOICE_LEAD = 0.1;
const VOICE_TAIL = 0.2;
// How long the end card holds after the Buddy has landed in it, in seconds.
const END_HOLD = 1;

function checkTotal(placed, total, fps) {
  if (total >= MIN_SECONDS * fps && total <= MAX_SECONDS * fps) return;
  const seconds = (frames) => (frames / fps).toFixed(1);
  const lengths = placed.map((b) => `${b.id} ${seconds(b.endFrame - b.startFrame)} s`).join(', ');
  throw new Error(`total ${seconds(total)} s is outside ${MIN_SECONDS}–${MAX_SECONDS} s (${lengths})`);
}

// The tolerance keeps 3.0000000001 s from costing a whole extra frame.
const framesFor = (seconds, fps) => Math.ceil(seconds * fps - 1e-6);

function voiceLine(voice, beat) {
  const line = voice.lines[beat.id];
  if (!line) throw new Error(`beat "${beat.id}" has no voice line: run npm run voice`);
  if (line.spoken !== beat.spoken || line.caption !== beat.caption) {
    throw new Error(`beat "${beat.id}" has an out of date voice line: run npm run voice`);
  }
  if (!Number.isFinite(line.seconds) || line.seconds <= 0) {
    throw new Error(`beat "${beat.id}" has a voice line with no length`);
  }
  return line;
}

// The beat lasts its line plus the padding, and no longer. A line is never sped
// up or cut off to fit.
function voiced(voice, beat, startFrame, fps) {
  const line = voiceLine(voice, beat);
  const lead = framesFor(VOICE_LEAD, fps);
  const lineFrames = framesFor(line.seconds, fps);
  // The end card has the Buddy land in the icon as the line finishes, and holds
  // the card for a second after that, where no line plays.
  const landing = frameOfDrawing(drawingFrom(startFrame + lead + lineFrames, fps), fps);
  const length =
    beat.buddy === 'hopIntoIcon' ? landing + framesFor(END_HOLD, fps) - startFrame : lead + lineFrames + framesFor(VOICE_TAIL, fps);
  if (length > maxFrames(beat, fps)) {
    throw new Error(
      `beat "${beat.id}": its voice line of ${line.seconds.toFixed(2)} s plus padding does not fit the ${beat.maxSeconds} s maximum`,
    );
  }
  return { length, voice: { file: line.file, startFrame: startFrame + lead, endFrame: startFrame + lead + lineFrames } };
}

const maxFrames = (beat, fps) => Math.floor(beat.maxSeconds * fps + 1e-6);

// With no voice there is no line to size a beat by, so it lasts its maximum.
const unvoiced = (beat, fps) => ({ length: maxFrames(beat, fps) });

export function beats({ script, voice }, { fps }) {
  if (voice && voice.voice !== script.voice) {
    throw new Error(`the voice manifest is for "${voice.voice}", the script names "${script.voice}": run npm run voice`);
  }
  let startFrame = 0;
  const placed = script.beats.map((beat) => {
    const { length, ...rest } = voice ? voiced(voice, beat, startFrame, fps) : unvoiced(beat, fps);
    const { id, shot, segment, buddy, caption } = beat;
    const result = { id, shot, segment, buddy, caption, startFrame, endFrame: startFrame + length, ...rest };
    startFrame = result.endFrame;
    return result;
  });
  checkTotal(placed, startFrame, fps);
  return { beats: placed, durationInFrames: startFrame };
}
