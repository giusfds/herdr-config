// Reading git: where the focused folder is, `git status`, branches, and what counts as pending/approved.
import { spaces, panes, focused, exec } from "herdr";

// Reads that write nothing under .git, so a folder watch elsewhere does not loop.
export const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
// Never wait on a password prompt nobody can see.
export const NETWORK = ["GIT_TERMINAL_PROMPT=0", "GIT_SSH_COMMAND=ssh -o BatchMode=yes"];

export function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
export const where = () => JSON.stringify(location());

// `git status --porcelain=v2 --branch -z`: branch, ahead/behind and each file's staged (x) and unstaged (y) state.
export async function readStatus(cwd, on) {
  if (!cwd) return null;
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
  if (top.code !== 0) return null;
  const root = top.stdout.trim();
  const r = await exec("git", [...READ, "status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"], { cwd: root, on });
  const s = { root, on, branch: null, upstream: null, ahead: 0, behind: 0, files: [], error: r.code ? r.stderr.trim() : null };
  const tokens = r.code ? [] : r.stdout.split("\0");
  for (let i = 0; i < tokens.length; i++) {
    const line = tokens[i];
    if (line.startsWith("# branch.head ")) s.branch = line.slice(14);
    else if (line.startsWith("# branch.upstream ")) s.upstream = line.slice(18);
    else if (line.startsWith("# branch.ab ")) { const [a, b] = line.slice(12).split(" "); s.ahead = Math.abs(+a); s.behind = Math.abs(+b); }
    else if (line.startsWith("? ")) s.files.push({ path: line.slice(2), x: ".", y: "?", fresh: true });
    else if (/^[12u] /.test(line)) {
      const parts = line.split(" "), skip = { 1: 8, 2: 9, u: 10 }[line[0]];
      s.files.push({ path: parts.slice(skip).join(" "), x: parts[1][0], y: parts[1][1], conflict: line[0] === "u" });
      if (line[0] === "2") i++; // a rename's next token is its old path
    }
  }
  return s;
}

// `git for-each-ref refs/heads refs/remotes`: local branches, then remote ones nobody has locally yet (origin/HEAD skipped).
export function parseBranches(out) {
  const local = [], remote = new Set();
  for (const ref of out.split("\n")) {
    const l = /^refs\/heads\/(.+)$/.exec(ref), r = /^refs\/remotes\/[^/]+\/(.+)$/.exec(ref);
    if (l) local.push(l[1]);
    else if (r && r[1] !== "HEAD") remote.add(r[1]);
  }
  const have = new Set(local);
  return [
    ...local.sort().map(name => ({ name, remote: false })),
    ...[...remote].filter(n => !have.has(n)).sort().map(name => ({ name, remote: true })),
  ];
}

export const plural = (n, one, many) =>`${n} ${n === 1 ? one : many}`;
export const pending = f => f.y !== ".";
export const approved = f => f.x !== "." && !f.fresh;
