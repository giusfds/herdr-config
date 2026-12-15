import { openMarkdown } from "./open.js";

// Clicking a .md path in a terminal opens it in a tab, not in the system's editor.
export function handleLink({ link, source }) {
  if (!link?.path) return "pass";
  openMarkdown(link.path, { machine: source?.machine ?? null, space: source?.space ?? null });
  return "handled";
}
