import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { iconTagsMissingAriaHidden } from "./iconScan.js";

// N5: a lucide icon is decoration (the control beside it, or its own aria-label,
// carries the name), so each one is hidden from assistive tech. jsdom can't
// walk every screen in every state, so this reads the source: every icon tag
// must say aria-hidden, or carry a name of its own.
const SRC = join(process.cwd(), "src");
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return walk(p);
    return /\.jsx$/.test(p) && !/\.test\.jsx$/.test(p) ? [p] : [];
  });

// Owned by another worker's tickets this run (the More page's rows and its
// sheets); each has its icons listed in the ticket 60 report to be fixed there.
const PENDING = new Set([
  "pages/MorePage.jsx",
  "components/SettingsList.jsx",
  "components/RecurringSheet.jsx",
  "components/TransferSheet.jsx",
  "components/AccountsSheet.jsx",
  "components/BudgetPeriodSheet.jsx",
]);

describe("decorative icons are hidden from assistive tech (N5)", () => {
  for (const file of walk(SRC)) {
    const rel = relative(SRC, file);
    if (PENDING.has(rel)) continue;
    it(rel, () => {
      expect(iconTagsMissingAriaHidden(readFileSync(file, "utf8"))).toEqual([]);
    });
  }
});
