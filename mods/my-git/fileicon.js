// The Files panel's Material icon for a path.
import { readTextFile, appHome } from "herdr";

// Same Material icon as the Files panel (its table, read once: mods can't import each other).
let ICONS = null;
readTextFile(`${appHome()}/mods/my-files/icons.js`).then(t => { ICONS = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }).catch(() => {});
export function fileIcon(path) {
  if (!ICONS) return "mods/my-files/file.svg";
  const n = path.split("/").pop().toLowerCase();
  let icon = ICONS.fileNames[n];
  for (let i = n.indexOf("."); !icon && i !== -1; i = n.indexOf(".", i + 1)) icon = ICONS.fileExtensions[n.slice(i + 1)];
  return `mods/my-files/material/${icon ?? ICONS.file}.svg`;
}
