// Turns the audit's measurements into the printed list: by page or sheet, one
// entry per kind of element and measurement (a calendar's thirty cells are one
// line), with the modes, widths and themes it showed up in.
const ORDER = { type: 0, tap: 1, contrast: 2 };
const unique = (list) => [...new Set(list)];

function where(combos, all) {
  if (combos.length === all.length) return "everywhere";
  const dims = [0, 1, 2].map((i) => unique(combos.map((c) => c.split("/")[i])).sort());
  const product = dims[0].length * dims[1].length * dims[2].length;
  return product === combos.length ? dims.map((d) => d.join(",")).join(" · ") : combos.sort().join(" ");
}

export function formatReport({ screens, runs, failures }) {
  const lines = [];
  const totals = { type: 0, tap: 0, contrast: 0 };
  let clean = 0;

  for (const { id } of screens) {
    const mine = runs.filter((run) => run.screen === id);
    if (!mine.length) continue;
    const all = mine.map((run) => `${run.mode}/${run.width}/${run.theme}`);
    const entries = new Map();
    // Tabs finish in any order; the list reads the same every run.
    mine.sort((a, b) => `${a.mode}/${a.width}/${a.theme}`.localeCompare(`${b.mode}/${b.width}/${b.theme}`));
    for (const run of mine) {
      const combo = `${run.mode}/${run.width}/${run.theme}`;
      for (const item of run.found) {
        const key = JSON.stringify([item.rule, item.kind, item.measure]);
        const entry = entries.get(key) ?? { ...item, names: new Set(), combos: new Map() };
        entry.names.add(item.name);
        entry.combos.set(combo, (entry.combos.get(combo) ?? 0) + 1);
        entries.set(key, entry);
      }
    }
    if (!entries.size) {
      clean += 1;
      continue;
    }
    lines.push("", `## ${id}`, `Measured: ${where(all, [])} (mode · width · theme)`);
    const inOrder = (a, b) =>
      ORDER[a.rule] - ORDER[b.rule] || a.kind.localeCompare(b.kind) || a.measure.localeCompare(b.measure);
    for (const entry of [...entries.values()].sort(inOrder)) {
      totals[entry.rule] += 1;
      const times = Math.max(...entry.combos.values());
      const names = [...entry.names]
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
        .slice(0, 4).map((n) => `"${n}"`).join(", ");
      const more = entry.names.size > 4 ? ` +${entry.names.size - 4} more` : "";
      lines.push(
        `- ${entry.rule}: ${entry.kind} ${names}${more}${times > 1 ? ` (×${times})` : ""} — ${entry.measure} [${where([...entry.combos.keys()], all)}]`
      );
    }
  }

  if (failures.length) {
    lines.push("", "## Could not open (not measured)");
    for (const f of failures) lines.push(`- ${f.screen} [${f.mode} · ${f.theme}]: ${f.error}`);
  }

  const count = totals.type + totals.tap + totals.contrast;
  lines.unshift(
    "# Floor audit",
    count
      ? `${count} violations: ${totals.type} type, ${totals.tap} tap, ${totals.contrast} contrast.`
      : "No violations.",
    `${screens.length} screens, ${runs.length} measurements, ${clean} screens clean, ${failures.length} failed to open.`
  );
  return lines.join("\n");
}
