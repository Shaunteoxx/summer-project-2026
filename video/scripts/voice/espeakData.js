// espeak-ng holds its data path in a 160-byte buffer (one of them the ending
// NUL), and a deep checkout's .venv goes past it.
const BUFFER = 160;

export const espeakDataDir = (installed, shortCopy) =>
  Buffer.byteLength(installed) < BUFFER ? installed : shortCopy;
