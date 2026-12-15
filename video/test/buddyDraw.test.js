// How one frame of the Buddy is drawn.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Buddy } from '../src/buddy/Buddy.jsx';

const draw = (props) => renderToStaticMarkup(createElement(Buddy, props));
// The vertical moves a part sits under, added up (grid units, down is positive).
const movedBy = (svg, part) => {
  const open = [];
  for (const [tag, closing, , attrs, selfClosing] of svg.matchAll(/<(\/?)(\w+)([^>]*?)(\/?)>/g)) {
    if (closing) open.pop();
    else {
      const move = Number(attrs.match(/transform="translate\(0 (-?[\d.]+)\)"/)?.[1] ?? 0);
      if (tag.includes(part)) return open.reduce((sum, y) => sum + y, move);
      if (!selfClosing) open.push(move);
    }
  }
  throw new Error(`no ${part} drawn`);
};

const SHADOW = 'fill-opacity="0.35"';
const FOOT = 'rx="56"';
const BODY = 'width="612"';

describe('the talking bounce', () => {
  const bounced = draw({ mouth: 1, lift: 30 });

  it('lifts the body with the feet and shadow planted', () => {
    expect(movedBy(bounced, BODY)).toBe(-30);
    expect(movedBy(bounced, FOOT)).toBe(0);
    expect(movedBy(bounced, SHADOW)).toBe(0);
  });

  it('keeps the body’s shape however loud the voice is', () => {
    const scales = (svg) => svg.match(/scale\([^)]*\)/g);
    expect(scales(bounced)).toEqual(scales(draw({ mouth: 0 })));
  });
});
