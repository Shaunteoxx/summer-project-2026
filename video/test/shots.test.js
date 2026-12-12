import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/timeline/buildTimeline.js';
import script from './fixtures/script.json';
import shots from './fixtures/shots.json';

// The fixture script's beats: hook 0-90, number 90-180, kopi 180-360,
// tomorrow 360-540, streak 540-630, end 630-750.
const build = (manifests = shots) => buildTimeline({ script, shots: manifests });

describe('shots', () => {
  it('gives every app beat its clip with in and out points', () => {
    expect(build().shots.map((s) => [s.beatId, s.clip, s.startFrame, s.endFrame, s.from, s.to])).toEqual([
      ['number', 'generated/shots/home-d.mp4', 90, 180, 0, 90],
      // the clip is shorter than the beat: its last frame is held from `to`
      ['kopi', 'generated/shots/log-kopi.mp4', 180, 360, 0, 150],
      // D+1's animation belongs to the last beat of the shot; the one before
      // holds the frame from before it
      ['tomorrow', 'generated/shots/home-d1.mp4', 360, 540, 0, 1],
      ['streak', 'generated/shots/home-d1.mp4', 540, 630, 0, 90],
    ]);
  });

  it('has no shots when nothing has been recorded', () => {
    expect(buildTimeline({ script, shots: null }).shots).toEqual([]);
  });

  it('refuses a beat whose shot has no manifest, naming both', () => {
    const { 'log-kopi': _, ...missing } = shots;
    expect(() => build(missing)).toThrow(/beat "kopi".*log-kopi/);
  });

  it('refuses a beat too short to show what its clip must show', () => {
    const long = { ...shots, 'log-kopi': { ...shots['log-kopi'], durationInFrames: 200, mustShowFrames: 181 } };
    expect(() => build(long)).toThrow(/beat "kopi" is 6.00 s.*log-kopi.*6.03 s/);
  });
});
