import { run, shared, setShared, spaces } from "herdr";

// Opens a Markdown file in its own tab of the shown space (or `space`), where the terminals are.
// A file already open there is selected instead of opened twice.
export function openMarkdown(path, { machine = null, space = null } = {}) {
  const sp = spaces().find(s => s.id === space) ?? spaces().find(s => s.active);
  if (!sp || !path) return;
  const parts = path.split("/").filter(Boolean);
  const open = shared("md-view.open") ?? {};
  const known = Object.entries(open).filter(([k]) => k.startsWith(`${sp.id}|`));
  const same = known.find(([, v]) => v.path === path && v.machine === machine);
  const tab = same && sp.tabs.find(t => t.name === same[0].slice(sp.id.length + 1));
  if (tab) return run("tab.select", { id: tab.id });
  // The file's name, with its folder when another open tab already has that name.
  let name = parts.at(-1);
  if (sp.tabs.some(t => t.name === name)) name = `${parts.at(-2) ?? ""}/${name}`;
  setShared("md-view.open", { ...open, [`${sp.id}|${name}`]: { path, machine } });
  if (machine === null) run("tab.new", { space: sp.id, name, folder: "/" + parts.slice(0, -1).join("/"), argv: ["/opt/homebrew/bin/nvim", path] });
  else run("tab.new", { space: sp.id, name, mod: "md-view", props: { file: path, machine } });
}
