import { describe, expect, it } from 'vitest';
import { loudness, readWav } from '../src/voice/loudness.js';

// `seconds` of a square wave at `level`, at 24 kHz.
const tone = (seconds, level) => Array.from({ length: Math.round(seconds * 24000) }, (_, i) => (i % 2 ? level : -level));

describe('a line’s loudness', () => {
  it('is one value per 30 fps frame, 0 to 1 against its loudest', () => {
    const { frames } = loudness([...tone(0.1, 0.5), ...tone(0.1, 0.25), ...tone(0.1, 0)], 24000, 30);
    expect(frames).toEqual([1, 1, 1, 0.5, 0.5, 0.5, 0, 0, 0]);
  });

  it('counts a part frame at the end', () => {
    expect(loudness(tone(0.05, 0.5), 24000, 30).frames).toEqual([1, 1]);
  });

  it('gives the line’s overall level in dBFS', () => {
    expect(loudness(tone(1, 0.1), 24000, 30).levelDb).toBeCloseTo(-20, 5);
  });

  it('refuses a silent line', () => {
    expect(() => loudness(tone(0.1, 0), 24000, 30)).toThrow(/silent/);
  });
});

describe('reading a rendered line', () => {
  const chunk = (id, data) => {
    const head = Buffer.alloc(8);
    head.write(id, 'ascii');
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
  };
  const wav = (samples, { format = 1, channels = 1, bits = 16 } = {}) => {
    const fmt = Buffer.alloc(16);
    fmt.writeUInt16LE(format, 0);
    fmt.writeUInt16LE(channels, 2);
    fmt.writeUInt32LE(24000, 4);
    fmt.writeUInt16LE(bits, 14);
    const data = Buffer.alloc(samples.length * 2);
    samples.forEach((s, i) => data.writeInt16LE(s, i * 2));
    const body = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), chunk('LIST', Buffer.from('odd')), chunk('data', data)]);
    return chunk('RIFF', body);
  };

  it('gives its samples from -1 to 1, past any other chunk', () => {
    expect(readWav(wav([16384, -32768, 0]))).toEqual({ rate: 24000, samples: [0.5, -1, 0] });
  });

  it.each([[{ format: 3 }], [{ channels: 2 }], [{ bits: 24 }]])('refuses anything but 16-bit mono: %o', (shape) => {
    expect(() => readWav(wav([0], shape))).toThrow(/16-bit mono/);
  });
});
