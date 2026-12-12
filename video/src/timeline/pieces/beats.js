const MIN_SECONDS = 23;
const MAX_SECONDS = 27;
// Silence around a voice line, so it doesn't start or end on a cut.
const VOICE_LEAD = 0.1;
const VOICE_TAIL = 0.2;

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

// The beat lasts as long as its line plus padding, never under its minimum.
// A line is never sped up or cut off to fit.
function voiced(voice, beat, startFrame, fps) {
  const line = voiceLine(voice, beat);
  const lead = framesFor(VOICE_LEAD, fps);
  const lineFrames = framesFor(line.seconds, fps);
  const needed = lead + lineFrames + framesFor(VOICE_TAIL, fps);
  if (needed > Math.floor(beat.maxSeconds * fps)) {
    throw new Error(
      `beat "${beat.id}": its voice line of ${line.seconds.toFixed(2)} s plus padding does not fit the ${beat.maxSeconds} s maximum`,
    );
  }
  return {
    length: Math.max(needed, Math.ceil(beat.minSeconds * fps)),
    voice: { file: line.file, startFrame: startFrame + lead, endFrame: startFrame + lead + lineFrames },
  };
}

// With no voice, a beat lasts the middle of its bounds.
const unvoiced = (beat, fps) => ({ length: Math.round(((beat.minSeconds + beat.maxSeconds) / 2) * fps) });

export function beats({ script, voice }, { fps }) {
  if (voice && voice.voice !== script.voice) {
    throw new Error(`the voice manifest is for "${voice.voice}", the script names "${script.voice}": run npm run voice`);
  }
  let startFrame = 0;
  const placed = script.beats.map((beat) => {
    const { length, ...rest } = voice ? voiced(voice, beat, startFrame, fps) : unvoiced(beat, fps);
    const result = { id: beat.id, shot: beat.shot, caption: beat.caption, startFrame, endFrame: startFrame + length, ...rest };
    startFrame = result.endFrame;
    return result;
  });
  checkTotal(placed, startFrame, fps);
  return { beats: placed, durationInFrames: startFrame };
}
