// How loud a rendered line is, from its audio: the Buddy's mouth and the music's
// level are worked out from these without the audio at build time.

// A 16-bit mono WAV, as synth.py writes, with samples from -1 to 1.
export function readWav(buffer) {
  let format;
  let samples;
  for (let at = 12; at + 8 <= buffer.length; ) {
    const id = buffer.toString('ascii', at, at + 4);
    const size = buffer.readUInt32LE(at + 4);
    const body = buffer.subarray(at + 8, at + 8 + size);
    if (id === 'fmt ') format = body;
    if (id === 'data') samples = body;
    at += 8 + size + (size % 2);
  }
  if (!samples || format?.readUInt16LE(0) !== 1 || format.readUInt16LE(2) !== 1 || format.readUInt16LE(14) !== 16) {
    throw new Error('not a 16-bit mono WAV');
  }
  return {
    rate: format.readUInt32LE(4),
    samples: Array.from({ length: samples.length / 2 }, (_, i) => samples.readInt16LE(i * 2) / 32768),
  };
}

const meanSquare = (samples) => samples.reduce((sum, s) => sum + s * s, 0) / samples.length;

// `frames`: each video frame's loudness, 0 to 1 against the line's loudest.
// `levelDb`: the whole line's RMS level in dBFS.
export function loudness(samples, rate, fps) {
  const each = rate / fps;
  const rms = Array.from({ length: Math.ceil(samples.length / each - 1e-6) }, (_, i) =>
    Math.sqrt(meanSquare(samples.slice(Math.round(i * each), Math.round((i + 1) * each))))
  );
  const peak = Math.max(...rms);
  if (!(peak > 0)) throw new Error('the line is silent');
  return {
    frames: rms.map((value) => Math.round((value / peak) * 1000) / 1000),
    levelDb: 10 * Math.log10(meanSquare(samples)),
  };
}
