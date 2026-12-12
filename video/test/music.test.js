import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { musicGainDb, TRACKS } from '../src/timeline/pieces/music.js';
import script from './fixtures/script.json';
import voice from './fixtures/voice.json';

const build = (track, lines = voice) =>
  buildTimeline({ script: { ...script, voice: lines.voice, music: track }, voice: lines });
const ids = TRACKS.map((t) => t.id);

// The music's gain below its own resting level on a frame.
const dipAt = (music, frame) => music.gainDb - musicGainDb(music, frame);

describe('the music bed', () => {
  it('is one of the 3 shortlisted Mixkit tracks, fetched into the ignored folder', () => {
    expect(TRACKS).toHaveLength(3);
    for (const track of TRACKS) {
      expect(track.url).toBe(`https://assets.mixkit.co/music/${track.id}/${track.id}.mp3`);
      expect(build(track.id).music.file).toBe(`generated/music/${track.id}.mp3`);
    }
  });

  it('is absent while the script names no track', () => {
    expect(build(null).music).toBeNull();
  });

  it('refuses a track that is not on the shortlist', () => {
    for (const track of ['999', 130, ['130'], '']) {
      expect(() => build(track)).toThrow(/music/);
    }
  });

  // The effects measure about -29 dBFS RMS against the voice, so 12 dB under is -41.
  it.each(ids)('rests about 12 dB under the sound effects: track %s', (id) => {
    const { rmsDb } = TRACKS.find((t) => t.id === id);
    expect(rmsDb + build(id).music.gainDb).toBeCloseTo(-41, 0);
  });

  it.each(ids)('dips 8 to 12 dB under every frame of every voice line: track %s', (id) => {
    const { music, beats } = build(id);
    expect(beats.every((b) => b.voice)).toBe(true);
    for (const { voice: line } of beats) {
      for (let frame = line.startFrame; frame < line.endFrame; frame += 1) {
        expect(dipAt(music, frame)).toBeGreaterThanOrEqual(8);
        expect(dipAt(music, frame)).toBeLessThanOrEqual(12);
      }
    }
  });

  it('follows the voice manifest: a shorter line lets the music back up sooner', () => {
    // The streak beat is held at its minimum, so only its line gets shorter.
    const shorter = { ...voice, lines: { ...voice.lines, streak: { ...voice.lines.streak, seconds: 1, words: [
      { text: 'Keep', start: 0, end: 0.3 }, { text: 'your', start: 0.3, end: 0.6 }, { text: 'streak.', start: 0.6, end: 1 },
    ] } } };
    const line = (timeline) => timeline.beats.find((b) => b.id === 'streak').voice;
    const long = build(ids[0]);
    const short = build(ids[0], shorter);
    const after = line(short).endFrame + 20;
    expect(after).toBeLessThan(line(long).endFrame);
    expect(dipAt(long.music, after)).toBeGreaterThanOrEqual(8);
    expect(dipAt(short.music, after)).toBe(0);
  });

  it('moves in steps small enough not to click, and fades out at the end', () => {
    const { music, durationInFrames } = build(ids[0]);
    const lastLineEnd = 0.9 * durationInFrames;
    for (let frame = 1; frame < lastLineEnd; frame += 1) {
      expect(Math.abs(musicGainDb(music, frame) - musicGainDb(music, frame - 1))).toBeLessThan(2.5);
    }
    expect(musicGainDb(music, durationInFrames - 1)).toBeLessThan(music.gainDb - 30);
  });

  // The cuts are fixed by the voice, so only where the track starts can move.
  it.each(ids)('starts where the cuts fall nearest its beats: track %s', (id) => {
    const { beatSeconds, firstBeat, fromSeconds } = TRACKS.find((t) => t.id === id);
    const { music, beats, fps } = build(id);
    const cuts = beats.filter((b, i) => i > 0 && b.shot !== beats[i - 1].shot).map((b) => b.startFrame / fps);
    const offBeat = (start, cut) => {
      const beat = (start + cut - firstBeat) / beatSeconds;
      return Math.abs(beat - Math.round(beat)) * beatSeconds;
    };
    expect(music.cutErrorsMs).toEqual(cuts.map((cut) => Math.round(offBeat(music.startSeconds, cut) * 1000)));
    const total = (start) => cuts.reduce((sum, cut) => sum + offBeat(start, cut), 0);
    // Only whole frames: a render can trim the track by nothing finer.
    const startFrame = music.startSeconds * fps;
    expect(startFrame).toBeCloseTo(Math.round(startFrame), 6);
    expect(music.startSeconds).toBeGreaterThanOrEqual(fromSeconds);
    for (let frame = Math.ceil(fromSeconds * fps); frame <= (fromSeconds + 8 * beatSeconds) * fps; frame += 1) {
      expect(total(music.startSeconds)).toBeLessThanOrEqual(total(frame / fps) + 1e-9);
    }
  });
});
