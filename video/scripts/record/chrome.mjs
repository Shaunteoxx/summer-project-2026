// A headless Chrome made to look like the app installed on an iPhone, driven
// over the DevTools protocol.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { withTimeout } from './timeout.js';

// No call to Chrome takes this long; one that does is hung.
export const CALL_LIMIT_MS = 30_000;
export const VIEW = { width: 390, height: 844, scale: 3 };
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';

// `where` names what the recorder is doing, for the error of a call that hangs.
export async function launchChrome(onEvent, where = () => 'Chrome') {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'bnm-record-'));
  const child = spawn(CHROME, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--hide-scrollbars',
    // Screencast frames come out at this density, not the emulated one.
    `--force-device-scale-factor=${VIEW.scale}`,
    `--window-size=${VIEW.width},${VIEW.height}`,
    'about:blank',
  ]);
  const close = async () => {
    const gone = child.exitCode === null ? new Promise((resolve) => child.once('exit', resolve)) : null;
    child.kill('SIGKILL');
    await gone;
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  const endpoint = await new Promise((resolve, reject) => {
    createInterface({ input: child.stderr }).on('line', (line) => {
      const match = line.match(/DevTools listening on (ws:\S+)/);
      if (match) resolve(match[1]);
    });
    child.on('error', reject);
    child.on('exit', (code) => reject(new Error(`Chrome exited ${code} before it was ready`)));
  });

  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('could not connect to Chrome'));
  });
  let sessionId;
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) =>
    withTimeout(
      new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject, method });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      }),
      CALL_LIMIT_MS,
      () => `${where()}: ${method}`
    );
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) return onEvent(message.method, message.params);
    const { resolve, reject, method } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(`${method}: ${message.error.message}`));
    else resolve(message.result);
  };

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  for (const domain of ['Page', 'Runtime', 'Network']) await send(`${domain}.enable`);
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', {
    width: VIEW.width,
    height: VIEW.height,
    screenWidth: VIEW.width,
    screenHeight: VIEW.height,
    deviceScaleFactor: VIEW.scale,
    mobile: true,
  });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setUserAgentOverride', { userAgent: USER_AGENT, platform: 'iPhone' });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Singapore' });
  await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
  await send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: 'dark' },
      { name: 'prefers-reduced-transparency', value: 'no-preference' },
      { name: 'prefers-reduced-motion', value: 'no-preference' },
    ],
  });
  return { send, close };
}
