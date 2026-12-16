// Where the voice step finds its Python environment and model weights: the
// package's own folder, or the main checkout's when a worktree has none.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pickVoiceHome } from '../scripts/voice/voiceHome.js';

const worktree = '/repo/.claude/worktrees/t1/video';
const main = '/repo/video';
const has = (...homes) => (file) => homes.some((h) => file === path.join(h, '.venv/bin/python'));

describe('the voice home', () => {
  it('is the package folder when it has its own environment', () => {
    expect(pickVoiceHome(worktree, main, has(worktree, main))).toBe(worktree);
  });

  it("is the main checkout's video folder when a worktree has none", () => {
    expect(pickVoiceHome(worktree, main, has(main))).toBe(main);
  });

  it('is missing when neither folder has an environment', () => {
    expect(pickVoiceHome(worktree, main, has())).toBeNull();
  });

  it('looks only at the package folder outside a git checkout', () => {
    expect(pickVoiceHome(worktree, null, has(main))).toBeNull();
    expect(pickVoiceHome(worktree, null, has(worktree))).toBe(worktree);
  });
});
