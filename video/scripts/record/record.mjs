// Records the six real shots against the throwaway story server, and saves the
// notification wording it would send:
//   home-d    Home on day D
//   log-kopi  + → 1.80 → F & B → save → Home with lower figures
//   home-d1   Home on D+1, where the app plays its own new-day animation
//   phone-plan  Transactions on D+1, with the Phone plan the app wrote
//   period-sheet  the budget period sheet on D+1: Month, Days, Allowance, then
//             closed with nothing saved
//   friends   the Friends leaderboard on D+1
// Writes public/generated/shots/<shot>.mp4 and <shot>.json, and
// public/generated/notifications.json. Any surprise (a
// refused request, a screen that disagrees with the API, something covering
// Home) fails the run.
import { spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { capture, encode } from './clip.mjs';
import { CALL_LIMIT_MS, launchChrome, VIEW } from './chrome.mjs';
import { withTimeout } from './timeout.js';
import { checkLeaderboard, checkNoWrites, checkPeriodSheet, checkRepeatRow, checkScreen, formatMoney } from './figures.js';
import { toClipBox } from './retime.js';
import { d1Segments } from './segments.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const frontend = path.join(root, '../frontend');
const outDir = path.join(root, 'public/generated/shots');
const notificationsFile = path.join(root, 'public/generated/notifications.json');
const FPS = 30;
const KOPI = 1.8;
const GREETING = 'Welcome back, Wei Ling';
const LINES = {
  hero: '[data-line="figure"]',
  today: '[data-line="today"] .num',
  remaining: '[data-line="remaining"]',
  count: '[data-line="count"]',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const children = [];
const problems = [];

function start(name, command, args, options, ready) {
  const child = spawn(command, args, options);
  children.push(child);
  return new Promise((resolve, reject) => {
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      createInterface({ input: stream }).on('line', (line) => {
        output += `${line}\n`;
        const match = line.match(ready);
        if (match) resolve(match);
      });
    }
    child.on('error', reject);
    child.on('exit', (code) => reject(new Error(`${name} exited ${code}: ${output}`)));
  });
}

const failOnProblems = () => {
  if (problems.length) throw new Error(`recording failed: ${problems.join('; ')}`);
};

async function record() {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await rm(notificationsFile, { force: true });

  const serverEnv = { ...process.env, STORY_API_PORT: '0', STORY_CONTROL_PORT: '0' };
  const [line] = await start('story server', process.execPath, ['story/server.js'], { cwd: root, env: serverEnv }, /^\{.*"api".*\}$/);
  const urls = JSON.parse(line);
  const [, appUrl] = await start(
    'app',
    path.join(frontend, 'node_modules/.bin/vite'),
    ['--host', '127.0.0.1', '--port', '5180'],
    { cwd: frontend, env: { ...process.env, API_URL: urls.api, VITE_API_URL: '', NO_COLOR: '1' } },
    /Local:\s+(http:\/\/\S+?)\/?$/
  );

  const control = async (route, init) => (await fetch(`${urls.control}${route}`, { ...init, signal: AbortSignal.timeout(CALL_LIMIT_MS) })).json();
  const { token } = await control('/token');

  // The app's own answers, newest per path, as the browser received them.
  const answers = new Map();
  const requests = new Map();
  // Every write the app sent, with the answer's status.
  const writes = [];
  const methods = new Map();
  // Every request the app sent, as it sent it.
  const sent = [];
  let camera;
  // The shot being recorded, for the error of a call that hangs.
  const where = { shot: 'home-d' };
  const chrome = await launchChrome((method, params) => {
    if (method === 'Page.screencastFrame') camera?.onFrame(params);
    if (method === 'Runtime.exceptionThrown') problems.push(`page error: ${params.exceptionDetails.exception?.description}`);
    if (method === 'Network.requestWillBeSent') {
      methods.set(params.requestId, params.request.method);
      sent.push({ method: params.request.method, url: params.request.url });
    }
    if (method === 'Network.responseReceived') {
      const { status, url } = params.response;
      const { pathname } = new URL(url);
      if (!pathname.startsWith('/api/')) return;
      if (status < 200 || status >= 300) problems.push(`${status} ${pathname}`);
      requests.set(params.requestId, { pathname, status });
      if (methods.get(params.requestId) !== 'GET') writes.push(`${methods.get(params.requestId)} ${pathname} ${status}`);
    }
    if (method === 'Network.loadingFinished' && requests.has(params.requestId)) {
      const { pathname } = requests.get(params.requestId);
      chrome
        .send('Network.getResponseBody', { requestId: params.requestId })
        .then(({ body }) => answers.set(pathname, JSON.parse(body)))
        .catch(() => {});
    }
    if (method === 'Network.loadingFailed' && requests.has(params.requestId)) {
      problems.push(`request failed: ${requests.get(params.requestId).pathname} ${params.errorText}`);
    }
  }, () => where.shot);

  try {
    await shoot({ chrome, control, token, appUrl, apiUrl: urls.api, answers, writes, sent, where, setCamera: (next) => (camera = next) });
  } finally {
    await chrome.close();
  }
}

async function shoot({ chrome, control, token, appUrl, apiUrl, answers, writes, sent, where, setCamera }) {
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await chrome.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(`in the page: ${exceptionDetails.exception?.description}`);
    return result.value;
  };
  const waitFor = async (expression, what, timeout = 20_000) => {
    const end = Date.now() + timeout;
    for (;;) {
      failOnProblems();
      const value = await evaluate(expression);
      if (value) return value;
      if (Date.now() > end) {
        const seen = await evaluate('document.body.innerText');
        throw new Error(`timed out waiting for ${what}. On screen:\n${seen}`);
      }
      await sleep(30);
    }
  };

  // The browser's clock: story time, still running.
  const { now } = await control('/day');
  await chrome.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `{
      const Real = Date;
      window.__storyOffset = ${Date.parse(now)} - Real.now();
      window.Date = class extends Real {
        constructor(...args) { args.length ? super(...args) : super(Real.now() + window.__storyOffset); }
        static now() { return Real.now() + window.__storyOffset; }
      };
      window.__setStoryNow = (iso) => { window.__storyOffset = Real.parse(iso) - Real.now(); };
      localStorage.setItem('bnm_token', ${JSON.stringify(token)});
      Object.defineProperty(navigator, 'standalone', { get: () => true });
    }`,
  });

  const loaded = `!document.querySelector('.animate-pulse')
    && ${JSON.stringify(Object.values(LINES))}.every((s) => document.querySelector(s))
    && document.fonts.status === 'loaded'`;
  const readScreen = () =>
    evaluate(`Object.fromEntries(Object.entries(${JSON.stringify(LINES)})
      .map(([name, s]) => [name, document.querySelector(s)?.innerText.trim()]))`);
  const covering = () =>
    evaluate(`[...document.querySelectorAll('[role="dialog"], [data-tour-card], [data-tour="quest.card"], [data-toast-id]')]
      .map((el) => el.getAttribute('data-tour') || el.getAttribute('role') || 'tour').join(', ')`);
  const confirmHome = async (shot) => {
    where.shot = shot;
    const greeting = await evaluate(`document.querySelector('[data-line="greeting"]')?.innerText.trim()`);
    if (greeting !== GREETING) throw new Error(`${shot}: Home greets "${greeting}", not "${GREETING}"`);
    const over = await covering();
    if (over) throw new Error(`${shot}: something covers Home: ${over}`);
  };

  const figuresFrom = () => {
    const streak = answers.get('/api/streak');
    const home = answers.get('/api/auth/home');
    if (!streak || !home) throw new Error('the app never received its streak and Home figures');
    return {
      hero: home.leftToSpend,
      budget: streak.today.budget,
      spent: streak.today.spent,
      remaining: streak.today.remaining,
      streak: streak.currentStreak,
    };
  };

  // Text boxes, not their full-width lines, in clip pixels.
  const boxes = async () => {
    const css = await evaluate(`(() => {
      const text = (s) => { const r = document.createRange(); r.selectNodeContents(document.querySelector(s)); return r.getBoundingClientRect(); };
      const plain = ({ x, y, width, height }) => ({ x, y, width, height });
      return {
        remainingLine: plain(text(${JSON.stringify(LINES.remaining)})),
        homeHero: plain(text(${JSON.stringify(LINES.hero)})),
        streakCount: plain(document.querySelector('[data-tour="streak.count"]').getBoundingClientRect()),
      };
    })()`);
    return Object.fromEntries(Object.entries(css).map(([name, box]) => [name, toClipBox(box, VIEW.scale)]));
  };

  const epoch = () => evaluate('(performance.timeOrigin + performance.now()) / 1000');

  const startCamera = async () => {
    const camera = capture(chrome);
    setCamera(camera);
    await camera.start();
    const end = Date.now() + 5000;
    while (!camera.frames.length) {
      if (Date.now() > end) throw new Error('Chrome sent no frames');
      await sleep(10);
    }
    return camera;
  };

  const finish = async (shot, camera, { start, durationInFrames, actionFrames, segments, badgeFrame, taps, figures, previous, boxed, surface }) => {
    await camera.stop();
    setCamera(null);
    failOnProblems();
    // Home's shots are checked line by line; another page brings its own check and boxes.
    const screen = boxed ? figures : await readScreen();
    if (!boxed) checkScreen(shot, screen, figures);
    await withTimeout(
      encode(camera.frames, { start, durationInFrames, fps: FPS, file: path.join(outDir, `${shot}.mp4`) }),
      120_000,
      () => `${shot}: encoding the clip`
    );
    const manifest = {
      shot,
      clip: `generated/shots/${shot}.mp4`,
      fps: FPS,
      durationInFrames,
      // How long the app's action runs from the clip's start: the timeline plays
      // it under the next line, or faster, when its beat is shorter.
      actionFrames,
      // Named moments a beat can play on their own.
      ...(segments && { segments }),
      // The clip frame the new badge appears on, where the shot has one.
      ...(badgeFrame !== undefined && { badgeFrame }),
      width: VIEW.width * VIEW.scale,
      height: VIEW.height * VIEW.scale,
      // Taps and boxes are in clip pixels; `frame` counts from the clip's start.
      taps: taps.map(({ time, x, y, target }) => ({
        frame: Math.round((time - start) * FPS),
        x: x * VIEW.scale,
        y: y * VIEW.scale,
        target,
      })),
      boxes: boxed ?? (await boxes()),
      ...(surface && { surface }),
      figures,
      ...(previous && { previous }),
    };
    await writeFile(path.join(outDir, `${shot}.json`), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`${shot}: ${(durationInFrames / FPS).toFixed(2)} s, ${camera.frames.length} captures, ${JSON.stringify(screen)}`);
  };

  // A finger down and up on a point of the page.
  const touch = async (point) => {
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await sleep(60);
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // Taps the element once it is on screen and has stopped moving, no sooner
  // than `at` seconds after `begun`, and notes it in `taps`.
  const tapper = (shot, begun, taps = []) => async (target, find, at = 0) => {
    const centre = `(() => { const el = ${find}; if (!el) return null; const r = el.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`;
    let point = await waitFor(centre, target);
    for (;;) {
      await sleep(50);
      const next = await waitFor(centre, target);
      if (next.x === point.x && next.y === point.y) break;
      point = next;
    }
    const wait = begun + at - (await epoch());
    if (wait > 0) await sleep(wait * 1000);
    const hit = await evaluate(`(() => { const el = ${find}; return el.contains(document.elementFromPoint(${point.x}, ${point.y})); })()`);
    if (!hit) throw new Error(`${shot}: ${target} is off screen or covered`);
    const time = await epoch();
    await touch(point);
    taps.push({ time, ...point, target });
  };

  // ---- Home on D
  await chrome.send('Page.navigate', { url: `${appUrl}/` });
  await waitFor(loaded, 'Home on D');
  // Past the figures' count-up.
  await sleep(3000);
  await confirmHome('home-d');
  const before = figuresFrom();
  let camera = await startCamera();
  let begun = camera.frames[0].time;
  await sleep(3600);
  await finish('home-d', camera, {
    start: begun,
    durationInFrames: 105,
    actionFrames: 0,
    taps: [],
    figures: { day: 'D', ...before },
  });

  // ---- Logging the kopi
  await confirmHome('log-kopi');
  camera = await startCamera();
  begun = camera.frames[0].time;
  const taps = [];
  const tap = tapper('log-kopi', begun, taps);
  const button = (text) =>
    `[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.innerText.trim() === ${JSON.stringify(text)})`;
  const labelled = (label) => `document.querySelector('[aria-label=${JSON.stringify(label)}]')`;

  await tap('add', labelled('Add a transaction'), 0.3);
  await tap('amount', `document.querySelector('#amount')`, 0.8);
  await tap('1', button('1'), 1.35);
  await tap('.', `document.querySelector('[role="dialog"] [aria-label="Decimal point"]')`, 1.55);
  await tap('8', button('8'), 1.75);
  await tap('0', button('0'), 1.95);
  await tap('use', button(`Use ${formatMoney(KOPI)}`), 2.35);
  await tap('category', button('F & B'), 2.85);
  await tap('save', `document.querySelector('[data-tour="entry.submit"]')`, 3.3);

  // Long enough for the sheet to leave and the figures to tick down.
  const lastTap = taps.at(-1).time;
  await sleep((lastTap + 1.6 - (await epoch())) * 1000);
  failOnProblems();
  if (writes.join() !== 'POST /api/transactions 201') {
    throw new Error(`log-kopi: expected one saved entry, the app sent: ${writes.join(', ') || 'nothing'}`);
  }
  if (await evaluate(`!!document.querySelector('[role="dialog"]')`)) {
    throw new Error('log-kopi: the entry sheet is still open');
  }
  const after = figuresFrom();
  if (after.spent !== KOPI) throw new Error(`log-kopi: the app has ${formatMoney(after.spent)} spent today`);
  const kopiFrames = Math.ceil((lastTap + 1.4 - begun) * FPS);
  await finish('log-kopi', camera, {
    start: begun,
    durationInFrames: kopiFrames,
    actionFrames: kopiFrames,
    taps,
    figures: { day: 'D', ...after },
    previous: { day: 'D', ...before },
  });

  // ---- Home on D+1: the same page, left on another tab overnight, then Home
  // tapped. A fresh load would count every figure up from zero over the
  // streak's own animation.
  await waitFor(`!document.querySelector('[data-toast-id]')`, 'the toast to leave');
  await evaluate(`document.querySelector('a[href="/tracker"]').click()`);
  await waitFor(`location.pathname === '/tracker' && !document.querySelector('.animate-pulse')`, 'Tracker');
  await sleep(1000);
  const next = await control('/day', { method: 'POST', body: JSON.stringify({ day: 'D+1' }) });
  await evaluate(`window.__setStoryNow(${JSON.stringify(next.now)})`);
  answers.clear();
  camera = await startCamera();
  // Notes the first moment Home is fully drawn, and when the count rolls.
  await evaluate(`(() => {
    const seen = (window.__seen = {});
    const watch = () => {
      const card = document.querySelector('[data-tour="streak.count"]');
      let opaque = !!card;
      for (let el = card; el; el = el.parentElement) opaque &&= getComputedStyle(el).opacity === '1';
      const now = (performance.timeOrigin + performance.now()) / 1000;
      const count = card?.querySelector('[data-line="count"]').innerText.trim();
      if (!seen.ready && location.pathname === '/' && opaque && ${loaded}) Object.assign(seen, { ready: now, count });
      if (seen.ready && !seen.rolled && count !== seen.count) seen.rolled = now;
      if (!seen.rolled) requestAnimationFrame(watch);
    };
    document.querySelector('a[href="/"]').click();
    requestAnimationFrame(watch);
  })()`);
  const seen = await waitFor(`window.__seen.rolled && window.__seen`, "D+1's streak to roll");
  await confirmHome('home-d1');
  if (seen.count !== String(before.streak)) {
    throw new Error(`home-d1: Home was first drawn with a streak of ${seen.count}, not ${before.streak}`);
  }
  // A frame's grace for the drawn page to reach the screen.
  begun = seen.ready + 1 / FPS;
  await sleep((begun + 3.3 - (await epoch())) * 1000);
  const tomorrow = figuresFrom();
  const caption = await evaluate(`document.querySelector('[data-line="caption"]').innerText.trim()`);
  if (caption !== 'New badge: Bronze') throw new Error(`home-d1: the streak reads "${caption}", not the Bronze badge`);
  // Through the roll, the badge and its burst.
  const rollFrames = Math.ceil((seen.rolled - begun + 1.4) * FPS);
  await finish('home-d1', camera, {
    start: begun,
    durationInFrames: 96,
    actionFrames: rollFrames,
    segments: d1Segments({ durationInFrames: 96, actionFrames: rollFrames }),
    // The badge and its line arrive with the count's roll. A clip frame shows the
    // last capture at or before it, so round up to the first frame after.
    badgeFrame: Math.ceil((seen.rolled - begun) * FPS),
    taps: [],
    figures: { day: 'D+1', ...tomorrow },
    previous: { day: 'D', ...after },
  });

  // ---- Transactions on D+1, for the row the app wrote. Home's Recent list is
  // below the fold, so it doesn't show there.
  await evaluate(`document.querySelector('a[href="/transactions"]').click()`);
  const ROW = `[...document.querySelectorAll('li[data-entry-key]')].find((li) => li.innerText.includes('Phone plan'))`;
  await waitFor(
    `location.pathname === '/transactions' && !document.querySelector('.animate-pulse')
      && !!(${ROW}) && document.fonts.status === 'loaded'`,
    'the Phone plan row in Transactions'
  );
  await sleep(2000);
  const above = await covering();
  if (above) throw new Error(`phone-plan: something covers the list: ${above}`);
  camera = await startCamera();
  begun = camera.frames[0].time;
  await sleep(2400);
  const row = await evaluate(`(() => {
    const li = ${ROW};
    const badge = li.querySelector('[data-tour="repeat-badge"]');
    const { x, y, width, height } = li.getBoundingClientRect();
    // The row must be on screen and not under the header or the dock.
    const clear = [y + 4, y + height - 4].every((at) => li.contains(document.elementFromPoint(x + width / 2, at)));
    return {
      name: li.querySelector('.line-clamp-2').innerText.trim(),
      amount: li.querySelector('.num').innerText.trim(),
      badge: badge?.querySelector('span:not(.sr-only)').innerText.trim(),
      surface: getComputedStyle(li.closest('ul')).backgroundColor,
      clear,
      box: { x, y, width, height },
    };
  })()`);
  if (!row.clear) throw new Error('phone-plan: the row is off screen or covered');
  const ledger = answers.get('/api/transactions');
  if (!ledger) throw new Error('phone-plan: the app never received its entries');
  const me = await (await fetch(`${apiUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const { box, surface, clear, ...shown } = row;
  checkRepeatRow(shown, ledger, me.recurring);
  await finish('phone-plan', camera, {
    start: begun,
    durationInFrames: 60,
    actionFrames: 0,
    taps: [],
    figures: { day: 'D+1', ...shown },
    boxed: { phonePlanRow: toClipBox(box, VIEW.scale) },
    surface,
  });

  // ---- The budget period sheet on D+1, looked through and closed unsaved
  const unsentFrom = sent.length;
  const open = tapper('period-sheet', await epoch());
  await open('More', `document.querySelector('a[href="/more"]')`);
  const ROW_PERIOD = `[...document.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith('Budget Period'))`;
  await waitFor(`location.pathname === '/more' && !document.querySelector('.animate-pulse') && !!(${ROW_PERIOD})`, 'More');
  // The page's own entrance, then the row where a finger can reach it.
  await sleep(600);
  await evaluate(`${ROW_PERIOD}.scrollIntoView({ block: 'center' })`);
  await open('Budget Period', ROW_PERIOD);
  const MODES = '[role="dialog"] [aria-label="Budget period mode"]';
  await waitFor(
    `document.querySelectorAll('${MODES} button').length === 3 && !document.querySelector('.animate-pulse')
      && document.fonts.status === 'loaded'`,
    'the budget period sheet and its tabs'
  );
  // Past the sheet's spring.
  await sleep(1200);
  const inFront = await evaluate(`document.querySelectorAll('[data-tour-card], [data-toast-id]').length`);
  if (inFront) throw new Error('period-sheet: a tour or a toast covers the sheet');
  const pressed = () => evaluate(`document.querySelector('${MODES} [aria-pressed="true"]').innerText.trim()`);
  if ((await pressed()) !== 'Month') throw new Error(`period-sheet: the sheet opens on ${await pressed()}, not Month`);
  camera = await startCamera();
  begun = camera.frames[0].time;
  const picks = [];
  const pick = tapper('period-sheet', begun, picks);
  const mode = (name) => `document.querySelector('[data-tour="period.${name}"]')`;
  // Once the video's zoom has arrived.
  await pick('Month', mode('month'), 0.6);
  await pick('Days', mode('days'), 1);
  await pick('Allowance', mode('term'), 1.6);
  const picked = picks.at(-1).time;
  await sleep((picked + 1.5 - (await epoch())) * 1000);
  const tab = await evaluate(`(() => {
    const group = document.querySelector('${MODES}');
    const line = group.nextElementSibling.querySelector('p');
    const text = document.createRange();
    text.selectNodeContents(line);
    const plain = ({ x, y, width, height }) => ({ x, y, width, height });
    return {
      line: line.innerText.trim(),
      pill: plain(group.querySelector('[aria-hidden="true"]').getBoundingClientRect()),
      lineBox: plain(text.getBoundingClientRect()),
      group: plain(group.getBoundingClientRect()),
    };
  })()`);
  const sheet = { pressed: await pressed(), line: tab.line };
  checkPeriodSheet(sheet);
  // The tabs and the line under them, which the video zooms to.
  const left = Math.min(tab.group.x, tab.lineBox.x);
  const right = Math.max(tab.group.x + tab.group.width, tab.lineBox.x + tab.lineBox.width);
  const modes = { x: left, y: tab.group.y, width: right - left, height: tab.lineBox.y + tab.lineBox.height - tab.group.y };
  await finish('period-sheet', camera, {
    start: begun,
    durationInFrames: Math.ceil((picked + 1.4 - begun) * FPS),
    // Until the pill has landed; the rest is the hold.
    actionFrames: Math.ceil((picked + 0.6 - begun) * FPS),
    taps: picks,
    figures: { day: 'D+1', ...sheet },
    boxed: {
      pill: toClipBox(tab.pill, VIEW.scale),
      allowanceLine: toClipBox(tab.lineBox, VIEW.scale),
      periodModes: toClipBox(modes, VIEW.scale),
    },
  });
  // Closed without saving.
  await open('Close', `document.querySelector('[role="dialog"] [aria-label="Close dialog"]')`);
  await waitFor(`!document.querySelector('[role="dialog"]')`, 'the sheet to close');
  await sleep(500);
  failOnProblems();
  checkNoWrites('period-sheet', sent.slice(unsentFrom));

  // ---- The Friends leaderboard on D+1
  // More's shortcuts are buttons, not links.
  const shortcut = `[...document.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith('Friends'))`;
  await waitFor(`!!${shortcut}`, 'More');
  await evaluate(`${shortcut}.click()`);
  const ROWS = '[data-tour="friends.leaderboard"] li';
  await waitFor(
    `location.pathname === '/friends' && !document.querySelector('.animate-pulse')
      && document.querySelectorAll('${ROWS}').length === 4 && document.fonts.status === 'loaded'`,
    'the Friends leaderboard'
  );
  // The rows come in one after another.
  await sleep(2000);
  const over = await covering();
  if (over) throw new Error(`friends: something covers the leaderboard: ${over}`);
  camera = await startCamera();
  begun = camera.frames[0].time;
  await sleep(2400);
  const board = answers.get('/api/friends/comparison');
  if (!board) throw new Error('friends: the app never received its leaderboard');
  const drawn = await evaluate(`[...document.querySelectorAll('${ROWS}')].map((li) => {
    const [rank, , names, rate] = li.children;
    const { x, y, width, height } = li.getBoundingClientRect();
    return { rank: rank.innerText.trim(), name: names.firstElementChild.innerText.trim(),
      you: names.children.length > 1, rate: rate.innerText.trim(), box: { x, y, width, height } };
  })`);
  checkLeaderboard(drawn, board.leaderboard);
  const heading = await evaluate(`(() => { const { x, y, width, height } =
    document.querySelector('[data-tour="friends.leaderboard"] h2').getBoundingClientRect(); return { x, y, width, height }; })()`);
  const rows = drawn.map(({ box }) => toClipBox(box, VIEW.scale));
  const [first, last] = [rows[0], rows.at(-1)];
  await finish('friends', camera, {
    start: begun,
    durationInFrames: 60,
    actionFrames: 0,
    taps: [],
    figures: { day: 'D+1', leaderboard: drawn.map(({ box, ...row }) => row) },
    boxed: {
      leaderboardHeading: toClipBox(heading, VIEW.scale),
      leaderboard: { ...first, height: last.y + last.height - first.y },
      ...Object.fromEntries(rows.map((box, i) => [`leaderboardRow${i + 1}`, box])),
    },
  });

  // ---- What the server would send, asked once D+1's Home has loaded
  const notifications = await control('/notifications');
  if (!notifications.morning) throw new Error(`notifications: ${notifications.message}`);
  await writeFile(notificationsFile, `${JSON.stringify(notifications, null, 2)}\n`);
  console.log(`notifications: ${JSON.stringify(notifications)}`);
}

try {
  await record();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  for (const child of children) child.kill('SIGTERM');
}
