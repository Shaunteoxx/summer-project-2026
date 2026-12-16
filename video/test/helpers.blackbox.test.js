// Black-box tests for the cover, SRT and recorder helpers, written from
// .scratch/blackbox/promo-video-v2/contract.md and the spec alone.
import { describe, expect, it } from 'vitest';
import { toSrt } from '../src/captions/srt.js';
import { CENTRE_3_4, COVER_BOXES, coverContent } from '../src/cover/cover.js';
import { CAPTION_BAND, SAFE } from '../src/timeline/camera.js';
import { checkLeaderboard, checkNoWrites, checkPeriodSheet, checkRepeatRow, formatMoney } from '../scripts/record/figures.js';
import { retime, toClipBox } from '../scripts/record/retime.js';
import { withTimeout } from '../scripts/record/timeout.js';
import shots from './fixtures/shots.json';

const meets = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
const inArea = (box, area) =>
  box.left >= area.left && box.left + box.width <= area.right && box.top >= area.top && box.top + box.height <= area.bottom;
const outcome = (fn) => {
  try {
    return { value: fn() };
  } catch (error) {
    return { error };
  }
};

// ---------------------------------------------------------------------- cover

describe('the cover', () => {
  it('is the centre 3:4 of a 1080 x 1920 frame', () => {
    expect(CENTRE_3_4).toEqual({ left: 0, right: 1080, top: 240, bottom: 1680 });
  });

  it('keeps the question, the figure, the label and the Buddy inside the centre 3:4 and the safe area', () => {
    expect(Object.keys(COVER_BOXES)).toEqual(expect.arrayContaining(['question', 'figure', 'label', 'buddy']));
    for (const [name, box] of Object.entries(COVER_BOXES)) {
      expect(inArea(box, CENTRE_3_4), `${name} in the centre 3:4`).toBe(true);
      expect(inArea(box, SAFE), `${name} in the safe area`).toBe(true);
    }
  });

  it('stands the Buddy clear of the words and the figure', () => {
    const { buddy, question, figure, label } = COVER_BOXES;
    for (const other of [question, figure, label]) expect(meets(buddy, other)).toBe(false);
  });

  it('keeps the words apart, in reading order, and clear of the caption band', () => {
    const { question, figure, label } = COVER_BOXES;
    expect(question.top + question.height).toBeLessThanOrEqual(figure.top);
    expect(figure.top + figure.height).toBeLessThanOrEqual(label.top);
    expect(meets(question, { left: 0, top: CAPTION_BAND.top, width: 1080, height: CAPTION_BAND.bottom - CAPTION_BAND.top })).toBe(false);
  });

  it('says the question, the figure as the app wrote it, and the label', () => {
    expect(coverContent(shots)).toEqual({ question: 'how much can I spend today?', figure: '$20.91', label: 'left to spend today' });
  });

  const withRemaining = (remaining) => ({ ...shots, 'home-d': { ...shots['home-d'], figures: { ...shots['home-d'].figures, remaining } } });

  it('follows the recording, whole cents and thousands separators', () => {
    expect(coverContent(withRemaining(7.5)).figure).toBe('$7.50');
    expect(coverContent(withRemaining(1234.5)).figure).toBe('$1,234.50');
    expect(coverContent(withRemaining(0.1 + 0.2)).figure).toBe('$0.30');
  });

  it.each([
    ['nothing recorded', null],
    ['undefined', undefined],
    ['a list', []],
    ['the D shot missing', { 'log-kopi': shots['log-kopi'] }],
    ['no figure', withRemaining(undefined)],
    ['nothing left', withRemaining(0)],
    ['a negative figure', withRemaining(-5)],
    ['negative zero', withRemaining(-0)],
    ['a list for the figure', withRemaining([20.91])],
    ['text for the figure', withRemaining('$20.91')],
    ['NaN', withRemaining(NaN)],
    ['Infinity', withRemaining(Infinity)],
  ])('is refused with %s', (_, recorded) => {
    expect(() => coverContent(recorded)).toThrow(/cover/i);
  });
});

// ------------------------------------------------------------------------ SRT

describe('the SRT', () => {
  const page = (startFrame, endFrame, ...texts) => ({ startFrame, endFrame, words: texts.map((text) => ({ text })) });

  it('numbers one cue per page from 1, with the page’s words and punctuation', () => {
    const srt = toSrt([page(0, 30, 'Go', 'now?'), page(30, 60, 'Kopi,', '20th…')], 30);
    expect(srt).toBe('1\n00:00:00,000 --> 00:00:01,000\nGo now?\n\n2\n00:00:01,000 --> 00:00:02,000\nKopi, 20th…\n');
  });

  it('keeps pages shown on screen or not, so every line is in the file', () => {
    const hidden = { ...page(60, 90, 'Broke', 'No', 'More.'), onScreen: false };
    expect(toSrt([page(0, 30, 'Hi'), hidden], 30)).toContain('Broke No More.');
  });

  it('times by frame at the given rate', () => {
    expect(toSrt([page(25, 50, 'a')], 25)).toContain('00:00:01,000 --> 00:00:02,000');
    expect(toSrt([page(60, 90, 'a')], 30)).toContain('00:00:02,000 --> 00:00:03,000');
  });

  it('counts minutes and hours', () => {
    expect(toSrt([page(1800, 108000, 'a')], 30)).toContain('00:01:00,000 --> 01:00:00,000');
  });

  it('rounds to the nearest millisecond and never writes 1000 ms', () => {
    // 1999 / 2000 s is 0.9995 s
    const srt = toSrt([page(1999, 4000, 'a')], 2000);
    expect(srt).not.toMatch(/,\d{4}/);
    expect(srt).toMatch(/00:00:0[01],\d{3} --> 00:00:02,000/);
    expect(toSrt([page(299, 300, 'a')], 30)).toContain('00:00:09,967 --> 00:00:10,000');
  });

  it('is empty for no pages', () => {
    expect(toSrt([], 30)).toBe('');
  });

  it.each([[undefined], [null], ['pages'], [7], [{}]])('refuses %j for pages rather than writing a file', (pages) => {
    expect(() => toSrt(pages, 30)).toThrow();
  });

  // Shaun, 2026-12-16 (v2-27): these helpers trust their callers (the app's API, Chrome, the script's 30 fps) and don't refuse junk input; a wrong figure already fails the recording's screen check.
  it.each([[0], [-30], [NaN], [undefined], ['30']])('trusts its caller for a rate of %j and still writes', (fps) => {
    expect(() => toSrt([page(0, 30, 'a')], fps)).not.toThrow();
  });

  it('refuses a page whose words are not a list', () => {
    expect(() => toSrt([{ startFrame: 0, endFrame: 30, words: 'Go now' }], 30)).toThrow();
  });
});

// ---------------------------------------------------------------- formatMoney

describe('formatMoney', () => {
  it.each([
    [270, '$270.00'],
    [12, '$12.00'],
    [0.07, '$0.07'],
    [1234.5, '$1,234.50'],
    [1234567.891, '$1,234,567.89'],
    [20.909999999999997, '$20.91'],
    [0.1 + 0.2, '$0.30'],
    [19.107692307692307, '$19.11'],
    [0, '$0.00'],
    [-0, '$0.00'],
    [-0.001, '$0.00'],
    [-0.004, '$0.00'],
    [-3, '-$3.00'],
    [-1234.5, '-$1,234.50'],
    [1e9, '$1,000,000,000.00'],
  ])('writes %s as %s', (value, text) => {
    expect(formatMoney(value)).toBe(text);
  });

  it('never writes a negative zero', () => {
    for (const v of [-0, -0.0001, -1e-9]) expect(formatMoney(v)).not.toMatch(/-/);
  });

  const noStrayFigure = (value) => {
    const { value: text, error } = outcome(() => formatMoney(value));
    if (!error) expect(String(text)).not.toMatch(/NaN|undefined|Infinity|object|null|true/);
  };
  it.each([[Infinity], [-Infinity], [null], [[5]], [true]])('gives no figure the app did not produce for %j', noStrayFigure);
  // Shaun, 2026-12-16 (v2-27): these helpers trust their callers (the app's API, Chrome, the script's 30 fps) and don't refuse junk input; a wrong figure already fails the recording's screen check.
  it.each([[NaN], ['abc'], [undefined], [{}]])('trusts its caller for %j and gives text, not an error', (value) => {
    expect(typeof formatMoney(value)).toBe('string');
  });

  it('formats a huge number with separators and two decimals', () => {
    expect(formatMoney(123456789012)).toBe('$123,456,789,012.00');
  });
});

// ---------------------------------------------------------------- checkNoWrites

describe('checkNoWrites', () => {
  const sent = (method, url = 'http://app/api/period/mode') => [{ method: 'GET', url: 'http://app/api/period' }, { method, url }];

  it.each(['GET', 'get', 'HEAD', 'OPTIONS'])('lets a %s through', (method) => {
    expect(() => checkNoWrites('period-sheet', sent(method))).not.toThrow();
  });

  it('passes a shot that sent nothing', () => {
    expect(() => checkNoWrites('period-sheet', [])).not.toThrow();
  });

  // Methods are case-sensitive (RFC 9110 §9.1) and the contract names POST, PUT, PATCH and DELETE.
  // fetch() uppercases post, put and delete itself but sends "patch" as written, so lowercase patch is the one that can reach the wire.
  const failsOn = (method) => {
    expect(() => checkNoWrites('period-sheet', sent(method))).toThrow(/period-sheet/);
    expect(() => checkNoWrites('period-sheet', sent(method))).toThrow(new RegExp(method, 'i'));
    expect(() => checkNoWrites('period-sheet', sent(method))).toThrow(/\/api\/period\/mode/);
  };
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('fails the run on a %s, naming the shot, the method and the request', failsOn);
  // Known failure, see BLACKBOX_FINDINGS.md. Bug 4: a lowercase patch passes.
  it.fails('fails the run on a lowercase patch, as fetch sends it, naming the shot, the method and the request', () => failsOn('patch'));

  it('fails on a write that came after many reads', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ method: 'GET', url: `http://app/api/x/${i}` }));
    expect(() => checkNoWrites('period-sheet', [...many, { method: 'DELETE', url: 'http://app/api/transactions/9' }])).toThrow(/DELETE.*transactions\/9/);
  });

  it.each([[undefined], [null], ['POST /api'], [7], [{}]])('does not pass quietly for requests that are %j', (requests) => {
    expect(() => checkNoWrites('period-sheet', requests)).toThrow();
  });

  const refusesRequest = (request) => {
    expect(() => checkNoWrites('period-sheet', [request])).toThrow();
  };
  it.each([[null]])('does not pass quietly for a request that is %j', refusesRequest);
  // Shaun, 2026-12-16 (v2-27): these helpers trust their callers (the app's API, Chrome, the script's 30 fps) and don't refuse junk input; a wrong figure already fails the recording's screen check.
  it.each([[{ url: 'http://app/api/period' }], [{ method: ['POST'], url: 'http://app/api/period' }], [{ method: 7, url: 'x' }]])(
    'trusts Chrome for a request that is %j',
    (request) => {
      expect(() => checkNoWrites('period-sheet', [request])).not.toThrow();
    },
  );
});

// ------------------------------------------------------------ checkPeriodSheet

describe('checkPeriodSheet', () => {
  const ok = { pressed: 'Allowance', line: 'One lump sum, spread over several months.' };

  it('accepts the Allowance tab with its line', () => {
    expect(() => checkPeriodSheet(ok)).not.toThrow();
  });

  it.each([
    ['another tab', { ...ok, pressed: 'Days' }],
    ['the Month tab', { ...ok, pressed: 'Month' }],
    ['no tab', { ...ok, pressed: undefined }],
    ['a list for the tab', { ...ok, pressed: ['Allowance'] }],
    ['another line', { ...ok, line: 'Runs for as many days as you pick, like a fortnight.' }],
    ['no line', { ...ok, line: undefined }],
    ['a blank line', { ...ok, line: '   ' }],
    ['a line without its full stop', { ...ok, line: 'One lump sum, spread over several months' }],
    ['the line with more after it', { ...ok, line: `${ok.line} Extra.` }],
    ['a list for the line', { ...ok, line: [ok.line] }],
    ['a huge line', { ...ok, line: 'x'.repeat(100000) }],
    ['a huge tab name', { ...ok, pressed: 'Allowance'.repeat(5000) }],
  ])('is refused with %s, naming the shot', (_, seen) => {
    expect(() => checkPeriodSheet(seen)).toThrow(/period-sheet/);
  });

  it.each([[undefined], [null], [[]], ['Allowance'], [7]])('is refused when given %j', (seen) => {
    expect(() => checkPeriodSheet(seen)).toThrow();
  });
});

// ------------------------------------------------------------- checkLeaderboard

describe('checkLeaderboard', () => {
  const board = [
    { username: 'maegan', percentageSaved: 42, isMe: false },
    { username: 'shaun', percentageSaved: 30, isMe: false },
    { username: 'junhao', percentageSaved: 18, isMe: false },
    { username: 'weiling', percentageSaved: 0, isMe: true },
  ];
  const onScreen = [
    { rank: '1', name: 'maegan', you: false, rate: '42%' },
    { rank: '2', name: 'shaun', you: false, rate: '30%' },
    { rank: '3', name: 'junhao', you: false, rate: '18%' },
    { rank: '4', name: 'weiling', you: true, rate: '0%' },
  ];
  const swap = (i, changes) => onScreen.map((r, j) => (i === j ? { ...r, ...changes } : r));

  it('accepts a screen that reads as the API answered', () => {
    expect(() => checkLeaderboard(onScreen, board)).not.toThrow();
  });

  it.each([
    ['another rate', swap(0, { rate: '41%' }), /maegan|41|42/],
    ['a rounded rate', swap(1, { rate: '31%' }), /shaun|31|30/],
    ['a rate with no percent sign', swap(2, { rate: '18' }), /junhao|18/],
    ['a rate with a decimal the app does not show', swap(2, { rate: '18.0%' }), /junhao|18/],
    ['another name', swap(0, { name: 'maeg…' }), /maegan|maeg/],
    ['the wrong "you" row', swap(0, { you: true }), /maegan|you/i],
    ['no "you" row', swap(3, { you: false }), /weiling|you/i],
    ['another order', [onScreen[1], onScreen[0], onScreen[2], onScreen[3]], /maegan|shaun|order|rank/i],
    ['a row missing', onScreen.slice(0, 3), /weiling|row|missing|4/i],
    ['an extra row', [...onScreen, { rank: '5', name: 'ghost', you: false, rate: '5%' }], /ghost|row|extra|5/i],
    ['no rows', [], /.*/],
  ])('is refused with %s, naming the friends shot and the mismatch', (_, rows, what) => {
    expect(() => checkLeaderboard(rows, board)).toThrow(/friends/);
    expect(() => checkLeaderboard(rows, board)).toThrow(what);
  });

  it('accepts the rate of 0 as 0%', () => {
    expect(() => checkLeaderboard(swap(3, { rate: '0%' }), board)).not.toThrow();
    expect(() => checkLeaderboard(swap(3, { rate: '-0%' }), board)).toThrow(/friends/);
  });

  it.each([[undefined], [null], ['maegan 42%'], [7], [{}], [[null]], [[{}]], [[{ name: ['maegan'], rate: ['42%'] }]]])(
    'does not pass quietly for a screen that is %j',
    (rows) => {
      expect(() => checkLeaderboard(rows, board)).toThrow();
    },
  );

  it.each([[undefined], [null], ['board'], [{}]])('does not pass quietly for an API answer that is %j', (api) => {
    expect(() => checkLeaderboard(onScreen, api)).toThrow();
  });
});

// ---------------------------------------------------------------- checkRepeatRow

describe('checkRepeatRow', () => {
  const rule = { id: 'r1', frequency: 'monthly' };
  const entry = { description: 'Phone plan', amount: 12, type: 'expense', recurringId: 'r1' };
  const row = { name: 'Phone plan', amount: '−$12.00', badge: 'Monthly' };

  it('accepts a row that reads as the app answered, in the app’s money format', () => {
    expect(() => checkRepeatRow(row, [entry], [rule])).not.toThrow();
  });

  it('accepts the amount for cents and float drift', () => {
    const cents = { ...entry, amount: 12.1 + 0.2 };
    expect(() => checkRepeatRow({ ...row, amount: '−$12.30' }, [cents], [rule])).not.toThrow();
  });

  it.each([
    ['another name', { ...row, name: 'Phone pl…' }, [entry], /Phone/],
    ['another amount', { ...row, amount: '−$13.00' }, [entry], /13|12|amount/i],
    ['an amount not in the app’s format', { ...row, amount: '−$12' }, [entry], /12|amount/i],
    ['a plus where the app writes a minus', { ...row, amount: '+$12.00' }, [entry], /12|amount/i],
    ['no badge', { ...row, badge: undefined }, [entry], /Monthly|badge/i],
    ['another badge', { ...row, badge: 'Repeats' }, [entry], /badge|Repeats|Monthly/i],
    ['a weekly rule under a Monthly badge', row, [entry], /badge|weekly|monthly/i],
    ['an entry no rule wrote', row, [{ ...entry, recurringId: null }], /rule|recurring|Phone/i],
    ['an entry of another rule', row, [{ ...entry, recurringId: 'r2' }], /rule|recurring|Phone/i],
    ['two entries', row, [entry, entry], /two|2|entries|Phone/i],
    ['no entries', row, [], /Phone|entr/i],
    ['an entry for another description', row, [{ ...entry, description: 'Gym' }], /Phone/i],
  ])('is refused with %s, naming the shot and the mismatch', (label, seen, entries, what) => {
    const rules = label.startsWith('a weekly') ? [{ ...rule, frequency: 'weekly' }] : [rule];
    expect(() => checkRepeatRow(seen, entries, rules)).toThrow(/phone-plan/);
    expect(() => checkRepeatRow(seen, entries, rules)).toThrow(what);
  });

  it.each([[undefined], [null], ['Phone plan'], [7], [[]]])('does not pass quietly for a row that is %j', (seen) => {
    expect(() => checkRepeatRow(seen, [entry], [rule])).toThrow();
  });

  it.each([[undefined], [null], ['entries'], [{}], [7]])('does not pass quietly for entries that are %j', (entries) => {
    expect(() => checkRepeatRow(row, entries, [rule])).toThrow();
  });

  it.each([[undefined], [null], [[]], ['rules'], [{}]])('does not pass quietly for rules that are %j', (rules) => {
    expect(() => checkRepeatRow(row, [entry], rules)).toThrow();
  });

  const refusesRow = (_, seen) => {
    expect(() => checkRepeatRow(seen, [entry], [rule])).toThrow(/phone-plan/);
  };
  it.each([['a huge name', { ...row, name: 'P'.repeat(100000) }]])('refuses %s', refusesRow);
  // Shaun, 2026-12-16 (v2-27): these helpers trust their callers (the app's API, Chrome, the script's 30 fps) and don't refuse junk input; a wrong figure already fails the recording's screen check.
  it.each([
    ['a list for the name', { ...row, name: ['Phone plan'] }],
    ['a list for the amount', { ...row, amount: ['−$12.00'] }],
  ])('trusts its caller for %s', (_, seen) => {
    expect(() => checkRepeatRow(seen, [entry], [rule])).not.toThrow();
  });
});

// ------------------------------------------------------------------ withTimeout

describe('withTimeout', () => {
  const never = () => new Promise(() => {});

  it('hands back what finishes in time', async () => {
    await expect(withTimeout(Promise.resolve(7), 100, () => 'x')).resolves.toBe(7);
    await expect(withTimeout(new Promise((r) => setTimeout(() => r('late-ish'), 10)), 500, () => 'x')).resolves.toBe('late-ish');
  });

  it('hands back a falsy answer unchanged', async () => {
    await expect(withTimeout(Promise.resolve(0), 100, () => 'x')).resolves.toBe(0);
    await expect(withTimeout(Promise.resolve(undefined), 100, () => 'x')).resolves.toBeUndefined();
  });

  it('passes on the failure of what it waits for, not a timeout', async () => {
    const boom = new Error('boom');
    await expect(withTimeout(Promise.reject(boom), 100, () => 'x')).rejects.toBe(boom);
  });

  it('fails a call that never answers, naming the shot and the call', async () => {
    await expect(withTimeout(never(), 20, () => 'log-kopi: Input.dispatchTouchEvent')).rejects.toThrow(/log-kopi: Input\.dispatchTouchEvent/);
  });

  it('says how long it waited', async () => {
    await expect(withTimeout(never(), 20, () => 'home-d: click')).rejects.toThrow(/0\.02 s|20 ms|0\.02/);
  });

  it('reads the description when time runs out, not when the call began', async () => {
    let shot = 'home-d';
    const waiting = withTimeout(never(), 20, () => `${shot}: goto`);
    shot = 'friends';
    await expect(waiting).rejects.toThrow('friends: goto');
  });

  it('fails in about the time asked for', async () => {
    const started = Date.now();
    await expect(withTimeout(never(), 60, () => 'x')).rejects.toThrow();
    const took = Date.now() - started;
    expect(took).toBeGreaterThanOrEqual(50);
    expect(took).toBeLessThan(1500);
  });

  it('settles once: an answer after the time does not turn the failure into a success', async () => {
    const slow = new Promise((resolve) => setTimeout(() => resolve('too late'), 80));
    await expect(withTimeout(slow, 20, () => 'x: slow')).rejects.toThrow(/x: slow/);
  });

  it('does not wait out its time once the call has answered', async () => {
    const started = Date.now();
    await withTimeout(Promise.resolve(), 60_000, () => 'x');
    await withTimeout(Promise.reject(new Error('e')), 60_000, () => 'x').catch(() => {});
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

// ------------------------------------------------------------- retime, toClipBox

describe('retime', () => {
  const captured = [9.9, 10.0, 10.05, 10.21, 10.22, 10.4];

  it('gives each frame the last capture at or before it, one entry per frame', () => {
    const picked = retime(captured, { start: 10, frames: 8, fps: 30 });
    expect(picked).toHaveLength(8);
    expect(picked).toEqual([1, 1, 2, 2, 2, 2, 2, 4]);
  });

  it('never goes back in time', () => {
    const picked = retime(captured, { start: 10, frames: 20, fps: 30 });
    expect(picked).toEqual([...picked].sort((a, b) => a - b));
  });

  it('is empty for no frames', () => {
    expect(retime(captured, { start: 10, frames: 0, fps: 30 })).toEqual([]);
  });

  it.each([[[]], [undefined], [null]])('refuses captures %j', (stamps) => {
    expect(() => retime(stamps, { start: 10, frames: 3, fps: 30 })).toThrow();
  });

  it('refuses a clip that starts before the first capture', () => {
    expect(() => retime(captured, { start: 9, frames: 3, fps: 30 })).toThrow(/before the first capture/);
  });
});

describe('toClipBox', () => {
  it('gives whole clip pixels that cover the scaled box', () => {
    for (const [box, scale] of [
      [{ x: 16.2, y: 400.5, width: 100.1, height: 20 }, 3],
      [{ x: 0.1, y: 0.2, width: 0.3, height: 0.7 }, 3],
      [{ x: 1.1, y: 2.2, width: 3.3, height: 4.4 }, 2],
      [{ x: 10, y: 20, width: 30, height: 40 }, 1],
    ]) {
      const c = toClipBox(box, scale);
      for (const v of Object.values(c)) expect(Number.isInteger(v)).toBe(true);
      expect(c.x).toBeLessThanOrEqual(box.x * scale + 1e-9);
      expect(c.y).toBeLessThanOrEqual(box.y * scale + 1e-9);
      expect(c.x + c.width).toBeGreaterThanOrEqual((box.x + box.width) * scale - 1e-9);
      expect(c.y + c.height).toBeGreaterThanOrEqual((box.y + box.height) * scale - 1e-9);
    }
  });

  it('keeps a whole-pixel box as it is at scale 1', () => {
    expect(toClipBox({ x: 10, y: 20, width: 30, height: 40 }, 1)).toEqual({ x: 10, y: 20, width: 30, height: 40 });
  });

  const refusesBox = (box) => {
    expect(() => toClipBox(box, 3)).toThrow();
  };
  it.each([[null], [undefined]])('refuses %j', refusesBox);
  // Shaun, 2026-12-16 (v2-27): these helpers trust their callers (the app's API, Chrome, the script's 30 fps) and don't refuse junk input; a wrong figure already fails the recording's screen check.
  it.each([['box'], [{ x: 'a', y: 0, width: 1, height: 1 }], [{ x: NaN, y: 0, width: 1, height: 1 }]])('trusts its caller for %j', (box) => {
    expect(() => toClipBox(box, 3)).not.toThrow();
  });
});
