// What moves in a beat besides the Buddy and the captions. The end card is
// bare on purpose (ticket 08): the Buddy's hop into the icon is all it has.
const BARE = ['end-card'];

export function motionOf(timeline, beatId) {
  const { tilts = [], flyingCards = [], kinetic = [], banners = [], drops = [], cards = [], countUp, beats } = timeline;
  const scene = beats.find((b) => b.id === beatId)?.shot === 'hook' ? ['the calendar flip'] : [];
  const here = (list, name) => (list.some((x) => x.beatId === beatId) ? [name] : []);
  return [
    ...scene,
    ...here(tilts, 'the tilt'),
    ...here(flyingCards, 'a flying card'),
    ...here(kinetic, 'kinetic type'),
    ...here(banners, 'a banner'),
    ...here(drops, 'a row drop'),
    ...here(cards, 'the leaderboard card'),
    ...(countUp?.beatId === beatId ? ['the count-up'] : []),
  ];
}

export const beatsWithoutMotion = (timeline) =>
  timeline.beats.filter((b) => !BARE.includes(b.shot) && motionOf(timeline, b.id).length === 0).map((b) => b.id);
