// Plain helpers for the spaces list: where a space is, repo names, clicking into a terminal, core machines.
import { spaces, panes, run, hc, openOverlay } from "herdr";

// Clicking a space goes to its plain terminal (not its agent); none yet → a new terminal tab in its folder.
export function openTerminal(id) {
  const s = spaces().find((x) => x.id === id);
  if (!s) return;
  const tabs = new Set(s.tabs.map((t) => t.id));
  const mine = panes().filter((p) => tabs.has(p.tab) && p.terminal);
  const term = mine.find((p) => p.focused && !p.program?.agent && !p.status) ?? mine.find((p) => !p.program?.agent && !p.status);
  if (term) return run("pane.focus", { pane: term.pane });
  run("tab.new", { space: id, folder: mine.find((p) => p.cwd)?.cwd ?? s.folder ?? "", name: "terminal" });
}

// Asks before closing a space; the confirm dialog runs space.close only on Enter / Confirm.
export function askCloseSpace(id, name) {
  openOverlay({
    mod: "confirm",
    kind: "dialog",
    modal: true,
    width: 420,
    height: 190,
    props: {
      title: "Fechar space?",
      detail: `"${name}" será fechado, junto com os terminais e agentes dele.`,
      command: { name: "space.close", args: { id } },
    },
  });
}

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
export function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

export function spaceLocations(sp, ps) {
  const spaceByTab = new Map();
  const cwdBySpace = new Map();
  for (const s of sp) for (const tab of s.tabs ?? []) spaceByTab.set(tab.id, s.id);
  // Pane order decides the first live folder, even for a space with multiple tabs.
  for (const pane of ps) {
    const id = spaceByTab.get(pane.tab);
    if (id && pane.cwd && !cwdBySpace.has(id)) cwdBySpace.set(id, pane.cwd);
  }
  const locations = sp.map(s => {
    const machine = s.machine ?? null;
    const cwd = cwdBySpace.get(s.id) ?? s.folder;
    return { machine, cwd, key: JSON.stringify([machine, cwd]) };
  });
  return { spaceByTab, locations };
}

export const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
export const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
export async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

export async function coreMachines() {
  const result = await hc(["machine", "ls", "--json"]);
  return result.code === 0 ? (JSON.parse(result.stdout).machines ?? []).filter(m => !m.temporary) : null;
}
