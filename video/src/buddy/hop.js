// The drawings of a hop, after prototype C's hop table: how far each stretches
// the figure about its feet ([across, up]), and how far the notes trail.
export const STAGES = {
  crouch: { stretch: [1.12, 0.86], notes: 5 },
  launch: { stretch: [0.92, 1.1], notes: 9 },
  top: { stretch: [1, 1], notes: 0 },
  fall: { stretch: [0.94, 1.08], notes: -10 },
  land: { stretch: [1.16, 0.84], notes: 7 },
  settle: { stretch: [1.04, 0.97], notes: 2 },
};
