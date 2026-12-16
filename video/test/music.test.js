import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import { COPY_TRIM_DB, music, musicGainDb, musicVolume, TRACKS } from '../src/timeline/pieces/music.js';
import voice from './fixtures/voice.json';
import { voiced } from './fixtures/voiced.js';

const build = (track, { level, lines = voice } = {}) =>
  buildTimeline({ script: { ...voiced, voice: lines.voice, music: track, musicLevel: level }, voice: lines });
const ids = TRACKS.map((t) => t.id);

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

  // The fixture's lines all measure -20 dBFS, and play 3 dB lower in the stereo mix.
  describe.each([8, 11, 14])('at a level of %i dB', (level) => {
    it.each(ids)('sits that far under the voice on every frame of every line: track %s', (id) => {
      const { rmsDb } = TRACKS.find((t) => t.id === id);
      const { music, beats } = build(id, { level });
      expect(beats.every((b) => b.voice)).toBe(true);
      for (const { voice: line } of beats) {
        for (let frame = line.startFrame; frame < line.endFrame; frame += 1) {
          expect(rmsDb + musicGainDb(music, frame)).toBeCloseTo(-23 - level, 5);
        }
      }
    });

    it('comes up 4 dB between lines, taking 6 frames to dip and 15 to return', () => {
      const spaced = { ...build(ids[0], { level }).music, ducks: [[60, 120], [200, 260]], durationInFrames: 400 };
      const under = (frame) => musicGainDb(spaced, frame) - musicGainDb(spaced, 90);
      expect(under(160)).toBeCloseTo(4, 5);
      expect([54, 57, 60].map(under)).toEqual([4, 2, 0].map((db) => expect.closeTo(db, 5)));
      expect(under(119)).toBeCloseTo(0, 5);
      expect(under(134)).toBeCloseTo(4, 5);
      expect(under(126.5)).toBeCloseTo(2, 5);
    });
  });

  // Remotion's render rounds every volume to 1/97, which at a music level's own
  // volume would be steps of 1.5 to 5 dB.
  it.each([8, 11, 14])('plays within half a dB of %i dB under the voice after Remotion rounds the volume', (level) => {
    for (const id of ids) {
      const { music, durationInFrames } = build(id, { level });
      for (let frame = 0; frame < durationInFrames - 18; frame += 1) {
        const volume = musicVolume(music, frame);
        expect(volume).toBeLessThanOrEqual(1);
        const rendered = 20 * Math.log10(Math.round(volume * 97) / 97) + COPY_TRIM_DB;
        expect(Math.abs(rendered - musicGainDb(music, frame))).toBeLessThan(0.5);
      }
    }
  });

  // Two lines a gap apart, straight into the music piece.
  const twoLines = (gap) =>
    music(
      { script: { music: ids[0], musicLevel: 8 }, voice: { lines: { a: { seconds: 2, levelDb: -20 }, b: { seconds: 2, levelDb: -20 } } } },
      { fps: 30, beats: [{ id: 'a', voice: { startFrame: 0, endFrame: 60 } }, { id: 'b', voice: { startFrame: 60 + gap, endFrame: 120 + gap } }], cues: [], durationInFrames: 200 + gap },
    );

  it('refuses a gap that would let the music rise more than 2 dB between lines (v2-26), naming the lines', () => {
    expect(() => twoLines(90)).toThrow(/the music would rise 4\.0 dB between the "a" and "b" lines/);
  });

  it('builds with the script\'s 0.3 s gaps, where it rises under 2 dB', () => {
    expect(() => twoLines(9)).not.toThrow();
  });

  it('refuses a voice too loud for the music to reach its level', () => {
    const lines = Object.fromEntries(Object.entries(voice.lines).map(([id, line]) => [id, { ...line, levelDb: -6 }]));
    expect(() => build(ids[0], { level: 8, lines: { ...voice, lines } })).toThrow(/too loud.*music/);
  });

  it('keeps one level for every line, so a quieter line doesn’t lower the music under it', () => {
    const quieter = { ...voice, lines: { ...voice.lines, kopi: { ...voice.lines.kopi, levelDb: -30 } } };
    const { music, beats } = build(ids[0], { level: 11, lines: quieter });
    const under = beats.map((b) => musicGainDb(music, b.voice.startFrame));
    expect(new Set(under).size).toBe(1);
    // One quiet line of six barely moves the measured voice level.
    expect(under[0]).toBeGreaterThan(musicGainDb(build(ids[0], { level: 11 }).music, beats[0].voice.startFrame) - 1);
  });

  it('refuses a voice line with no measured level, naming the beat', () => {
    const { levelDb, ...stale } = voice.lines.kopi;
    const lines = { ...voice, lines: { ...voice.lines, kopi: stale } };
    expect(() => build(ids[0], { lines })).toThrow(/beat "kopi".*level.*npm run voice/);
  });

  it.each([undefined, null])('makes three masters named by level while the script picks none (%s)', (level) => {
    const { music, masters } = build(ids[0], { level });
    expect(masters.map((m) => m.name)).toEqual(['promo-master-8db.mp4', 'promo-master-11db.mp4', 'promo-master-14db.mp4']);
    expect(masters.map((m) => m.music)).toEqual([8, 11, 14].map((picked) => build(ids[0], { level: picked }).music));
    // Studio plays the middle one.
    expect(music).toEqual(masters[1].music);
  });

  it.each([8, 11, 14])('makes one master once the script picks %i', (level) => {
    const { music, masters } = build(ids[0], { level });
    expect(masters).toEqual([{ name: 'promo-master.mp4', music }]);
  });

  it('makes no master while the script names no track', () => {
    expect(build(null).masters).toEqual([]);
  });

  it.each([10, 0, '8', 'none', [8], true])('refuses a music level of %o', (level) => {
    expect(() => build(ids[0], { level })).toThrow(/music level/);
  });

  it('follows the voice manifest: it dips under each line where the line falls', () => {
    const { music, beats } = build(ids[0]);
    expect(music.ducks).toEqual(beats.map((b) => [b.voice.startFrame, b.voice.endFrame]));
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
