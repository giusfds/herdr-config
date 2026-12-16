import { run, shared, setShared, spaces } from "herdr";

// Where a clicked file opens: always a tab of the shown space (the main screen), never the narrow panel.
//   images (SVG too)  -> file-view, as a picture
//   JSON              -> file-view, formatted
//   Markdown          -> md-view's tab (nvim here)
//   binary formats    -> null: the panel's own preview says it can't show them
//   anything else     -> nvim (code, config, text, files with no extension)
const IMAGE = /\.(svg|png|jpe?g|gif|webp|bmp|ico|avif)$/i;
const JSON_FILE = /\.json$/i;
const BINARY = /\.(pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|dmg|iso|exe|dll|so|dylib|class|jar|war|o|a|bin|wasm|pyc|db|sqlite3?|xlsx?|docx?|pptx?|mp[34]|mov|avi|mkv|wav|flac|ogg|woff2?|ttf|otf|eot|psd|ai|heic|tiff?)$/i;
const NVIM = "/opt/homebrew/bin/nvim";

// How to open `name`, or null to leave it to the side preview.
export function route(name, machine) {
  if (BINARY.test(name)) return null;
  if (IMAGE.test(name)) return machine === null ? { mod: "file-view", kind: "image" } : null; // the picture is read from this computer's disk
  if (JSON_FILE.test(name)) return { mod: "file-view", kind: "json" };
  return machine === null ? { nvim: true } : /\.(md|markdown|mdx)$/i.test(name) ? { mod: "md-view" } : null;
}

// Opens `file` in its own tab; one already open there is selected instead of opened twice.
// Returns false when the file belongs to the side preview.
export function openFile(file, machine) {
  const how = route(file.split("/").pop(), machine);
  if (!how) return false;
  const sp = spaces().find(s => s.active);
  if (!sp) return false;
  const open = shared("md-view.open") ?? {};
  const same = Object.entries(open).find(([k, v]) => k.startsWith(`${sp.id}|`) && v.path === file && v.machine === machine);
  const tab = same && sp.tabs.find(t => t.name === same[0].slice(sp.id.length + 1));
  if (tab) { run("tab.select", { id: tab.id }); return true; }
  const parts = file.split("/").filter(Boolean);
  let name = parts.at(-1);
  if (sp.tabs.some(t => t.name === name)) name = `${parts.at(-2) ?? ""}/${name}`;
  setShared("md-view.open", { ...open, [`${sp.id}|${name}`]: { path: file, machine } });
  if (how.nvim) run("tab.new", { space: sp.id, name, folder: "/" + parts.slice(0, -1).join("/"), argv: [NVIM, file] });
  else run("tab.new", { space: sp.id, name, mod: how.mod, props: { file, machine, kind: how.kind } });
  return true;
}
