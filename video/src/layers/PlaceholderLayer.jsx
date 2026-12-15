import { AbsoluteFill, Sequence } from 'remotion';

// A card per beat with nothing recorded or drawn yet, inside the 9:16 safe area (centre 80%
// wide, clear of the top and bottom of the frame).
export const PlaceholderLayer = ({ timeline }) =>
  timeline.beats.map((beat, index) => [...timeline.shots, ...timeline.banners].some((drawn) => drawn.beatId === beat.id) ? null : (
    <Sequence key={beat.id} name={beat.id} from={beat.showFrom} durationInFrames={beat.showTo - beat.showFrom}>
      <AbsoluteFill
        style={{
          padding: '260px 108px 1070px',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          fontFamily: 'Helvetica, Arial, sans-serif',
          color: '#fff',
        }}
      >
        <div style={{ fontSize: 40, opacity: 0.6 }}>
          Beat {index + 1} of {timeline.beats.length} · shot: {beat.shot}
        </div>
        <div style={{ fontSize: 110, fontWeight: 700, margin: '32px 0 64px' }}>{beat.id}</div>
        <div style={{ fontSize: 60, fontWeight: 700, lineHeight: 1.3 }}>{beat.caption}</div>
      </AbsoluteFill>
    </Sequence>
  ));
