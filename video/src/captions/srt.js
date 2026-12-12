const pad = (value, width = 2) => String(value).padStart(width, '0');

function time(frame, fps) {
  const ms = Math.round((frame * 1000) / fps);
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor(ms / 60000) % 60;
  const seconds = Math.floor(ms / 1000) % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(ms % 1000, 3)}`;
}

// The timeline's caption pages as an SRT file, one cue per page.
export const toSrt = (pages, fps) =>
  pages
    .map((page, i) => {
      const text = page.words.map((w) => w.text).join(' ');
      return `${i + 1}\n${time(page.startFrame, fps)} --> ${time(page.endFrame, fps)}\n${text}\n`;
    })
    .join('\n');
