import { AbsoluteFill } from 'remotion';
import { BannerLayer } from './layers/BannerLayer.jsx';
import { BuddyLayer } from './layers/BuddyLayer.jsx';
import { CardLayer } from './layers/CardLayer.jsx';
import { CaptionLayer } from './layers/CaptionLayer.jsx';
import { CountUpLayer } from './layers/CountUpLayer.jsx';
import { FlyingCardLayer } from './layers/FlyingCardLayer.jsx';
import { EndCardLayer } from './layers/EndCardLayer.jsx';
import { HookLayer } from './layers/HookLayer.jsx';
import { HudLayer } from './layers/HudLayer.jsx';
import { KineticLayer } from './layers/KineticLayer.jsx';
import { MusicLayer } from './layers/MusicLayer.jsx';
import { PlaceholderLayer } from './layers/PlaceholderLayer.jsx';
import { SfxLayer } from './layers/SfxLayer.jsx';
import { ShotLayer } from './layers/ShotLayer.jsx';
import { TapLayer } from './layers/TapLayer.jsx';
import { VoiceLayer } from './layers/VoiceLayer.jsx';
import { colour } from './scenes/look.js';

// Bottom to top. A real scene is opaque and covers the placeholder under it.
const LAYERS = [
  PlaceholderLayer,
  ShotLayer,
  CardLayer,
  FlyingCardLayer,
  HudLayer,
  TapLayer,
  HookLayer,
  EndCardLayer,
  CountUpLayer,
  BannerLayer,
  KineticLayer,
  BuddyLayer,
  CaptionLayer,
  VoiceLayer,
  SfxLayer,
  MusicLayer,
];

export const Promo = ({ timeline }) => (
  <AbsoluteFill style={{ backgroundColor: colour.canvas }}>
    {LAYERS.map((Layer) => (
      <Layer key={Layer.name} timeline={timeline} />
    ))}
  </AbsoluteFill>
);
