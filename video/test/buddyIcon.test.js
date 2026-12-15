// The Buddy is the app's icon come alive: its wallet is checked against the art
// the app's own icon module draws, so neither can change alone.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { iconSvg } from '../../frontend/scripts/icon-art.mjs';
import { Wallet, WalletDefs } from '../src/buddy/Wallet.jsx';

const attributes = (text) => Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
const value = (v) => (v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : v.replace(/url\(#(?:buddy-)?/, 'url(#'));
const named = (attrs) => Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, value(v)]));

// Every rect and circle, with the transforms, clips and filters it sits under.
function shapes(svg) {
  const found = [];
  const open = [];
  for (const [, closing, tag, text, selfClosing] of svg.matchAll(/<(\/?)(\w+)([^>]*?)(\/?)>/g)) {
    if (closing) open.pop();
    else {
      const { id, ...attrs } = attributes(text);
      if (tag === 'rect' || tag === 'circle') {
        found.push({ tag, ...named(attrs), under: open.filter(Boolean) });
      }
      if (!selfClosing) {
        const inherited = named(attrs);
        open.push(tag === 'clipPath' ? 'clipPath' : Object.keys(inherited).length && tag === 'g' ? inherited : null);
      }
    }
  }
  return found;
}

const gradient = (svg, name) => {
  const [, head, stops] = svg.match(new RegExp(`<linearGradient id="(?:buddy-)?${name}"([^>]*)>(.*?)</linearGradient>`));
  const { id, ...at } = attributes(head);
  return { ...named(at), stops: [...stops.matchAll(/<stop([^>]*?)\/?>/g)].map(([, t]) => named(attributes(t))) };
};

const icon = iconSvg({ art: 'wallet' });
// The wallet is what the icon draws on its tile, inside the placing group.
const art = icon.slice(icon.indexOf('<g transform="translate('));
const drawn = renderToStaticMarkup(createElement('svg', null, createElement(WalletDefs), createElement(Wallet)));

describe('the Buddy’s wallet against the app’s icon', () => {
  it('has the same wallet, tab, snap and notes', () => {
    const expected = shapes(art).map((s) => ({ ...s, under: s.under.filter((u) => !u.transform?.startsWith?.('translate(')) }));
    const actual = shapes(drawn);
    // Body, tab, snap, two notes with their print, and the pocket's shade.
    expect(actual.length).toBeGreaterThanOrEqual(12);
    expect(actual).toEqual(expected);
  });

  it.each(['white', 'green'])('fills with the same %s', (name) => {
    expect(gradient(drawn, name)).toEqual(gradient(icon, name));
  });
});
