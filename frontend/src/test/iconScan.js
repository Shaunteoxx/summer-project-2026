/**
 * Finds the JSX icon tags in a source file that are neither aria-hidden nor
 * named. An icon is a tag whose name is imported from lucide-react, or is a
 * variable used as a component named like one (`Icon`, `x.icon`).
 * Returns the offending tags' first lines.
 */
export function iconTagsMissingAriaHidden(src) {
  const names = new Set();
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
    for (const part of m[1].split(",")) {
      const [, local] = part.trim().match(/(?:\w+\s+as\s+)?(\w+)$/) ?? [];
      if (local) names.add(local);
    }
  }
  const out = [];
  const re = /<([A-Za-z_][\w.]*)\b/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const tag = m[1];
    const isIcon = names.has(tag) || /^Icon$/.test(tag) || /\.icon$/.test(tag);
    if (!isIcon) continue;
    // Walk to the end of the opening tag: the first ">" outside braces.
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0 && src[i - 1] !== "=") break;
    }
    const text = src.slice(m.index, i + 1);
    if (/aria-hidden|aria-label|aria-labelledby|role=/.test(text)) continue;
    out.push(text.split("\n")[0].trim());
  }
  return out;
}
