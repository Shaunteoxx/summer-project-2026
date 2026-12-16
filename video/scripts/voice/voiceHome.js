// The folder holding the voice step's `.venv` and `models/`. A worker's worktree
// usually has neither (they are big and gitignored), so it borrows the main
// checkout's: one environment serves every worktree.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export function pickVoiceHome(root, mainRoot, exists) {
  return [root, mainRoot].filter(Boolean).find((home) => exists(path.join(home, '.venv/bin/python'))) ?? null;
}

// The same package folder in the main checkout, or null outside a git checkout.
function mainCheckoutRoot(root) {
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
    return path.join(path.dirname(common), path.relative(git('rev-parse', '--show-toplevel'), root));
  } catch {
    return null;
  }
}

export function voiceHome(root) {
  return pickVoiceHome(root, mainCheckoutRoot(root), existsSync);
}
