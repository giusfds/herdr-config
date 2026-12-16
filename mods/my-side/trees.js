// Which git tree each agent works in, to warn when several busy agents share one that already has changes.
import { exec, panes, agents, window } from "herdr";

// { [cwd]: { root, files } } for every local agent's folder that is inside a git repo.
export async function readTrees() {
  if (!window()?.visible) return null;
  const where = new Map(panes().map(p => [p.pane, p.cwd]));
  const dirs = new Set(agents().filter(a => !a.address.includes("/")).map(a => where.get(a.pane)).filter(Boolean));
  const next = {};
  await Promise.all([...dirs].map(async cwd => {
    try {
      const r = await exec("sh", ["-c", 'r=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0; echo "$r"; git --no-optional-locks -c core.fsmonitor=false status --porcelain 2>/dev/null | wc -l'], { cwd, timeout: 10000 });
      const [root, n] = r.stdout.trim().split("\n");
      if (root) next[cwd] = { root, files: Number(n) || 0 };
    } catch {}
  }));
  return next;
}

// address -> warning text, for agents busy (working or waiting on you) in one tree that already has changes.
export function clashes(trees, list) {
  const where = new Map(panes().map(p => [p.pane, p]));
  const byRoot = new Map();
  for (const a of list) {
    if (a.status !== "working" && a.status !== "blocked") continue;
    const tree = trees[where.get(a.pane)?.cwd];
    if (!tree || !tree.files) continue;
    if (!byRoot.has(tree.root)) byRoot.set(tree.root, { tree, agents: [], branch: where.get(a.pane)?.branch });
    byRoot.get(tree.root).agents.push(a);
  }
  const out = new Map();
  for (const { tree, agents: group, branch } of byRoot.values()) {
    if (group.length < 2) continue;
    const text = `${group.length} agentes ativos na mesma pasta${branch ? ` (${branch})` : ""}, com ${tree.files} ${tree.files === 1 ? "arquivo modificado" : "arquivos modificados"}: podem editar os mesmos arquivos. Use "In its own branch" para separar.`;
    for (const a of group) out.set(a.address, text);
  }
  return out;
}
