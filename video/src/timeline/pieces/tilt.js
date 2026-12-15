// The phone flies in tilted at the number beat and is flat by the time the camera
// starts pushing in, so no zoom target is ever in focus while it is tilted.
const FROM = { x: 40, y: -16 };

export function tilt(_inputs, { shots, zooms }) {
  return {
    tilts: zooms
      .filter((zoom) => zoom.target === 'remainingLine')
      .slice(0, 1)
      .map((zoom) => ({
        beatId: zoom.beatId,
        startFrame: shots.find((s) => s.beatId === zoom.beatId && s.shot === zoom.shot).startFrame,
        endFrame: zoom.startFrame,
        from: FROM,
      })),
  };
}
