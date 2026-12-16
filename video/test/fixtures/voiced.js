// The fixture script with its voice, and room for every fixture line.
import script from './script.json';

export const voiced = { ...script, voice: 'fixture-voice', beats: script.beats.map((b) => ({ ...b, maxSeconds: 9 })) };
