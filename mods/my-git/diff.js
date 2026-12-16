// One file's `git diff` -> numbered hunks, each with the patch that stages (or unstages) just it.
export const MAX_ROWS = 2000;

const untab = text => text.replace(/[^\t]*\t/g, s => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

// Numbers each line of one hunk.
export function hunkRows(lines) {
  let old = 0, next = 0;
  return lines.map(line => {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (m) { old = +m[1]; next = +m[2]; return { kind: "@", text: line }; }
    const kind = line[0], text = untab(line.slice(1)) || " ";
    if (kind === "-") return { kind, number: old++, text };
    if (kind === "+") return { kind, number: next++, text };
    if (kind === " ") { old++; return { kind, number: next++, text }; }
    return { kind: "", text: line };
  });
}

// One file's `git diff` -> hunks, each with the patch that stages (or unstages) just it.
export function parseDiff(out) {
  const lines = out.replace(/\n$/, "").split("\n"), first = lines.findIndex(l => l.startsWith("@@"));
  if (first < 0) return [];
  const header = lines.slice(0, first), hunks = [];
  for (const l of lines.slice(first)) { if (l.startsWith("@@")) hunks.push([l]); else hunks.at(-1).push(l); }
  return hunks.map(h => ({ rows: hunkRows(h), patch: [...header, ...h].join("\n") + "\n" }));
}
