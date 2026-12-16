import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { closeOverlay, exec, keys, knownAgents, machines, openOverlay, panes, props, run, setShared, shared, spaces, window } from "herdr";
import { coreMachines, DEFAULT_COLOR, PALETTE, markFill, place } from "./spaces.js";

export function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}


// Agents the menu finds by itself. knownAgents() covers Herdr's table (Claude, Kiro, Codex, Qwen...).
// For anything else, the command names on PATH are matched against these patterns, so a new
// wrapper (claude-glm, claude-kimi, a "deepseek" CLI...) shows up without editing anything.
const AGENT_NAMES = /^(claude|kiro-cli|codex|gemini|qwen|qwen-code|kimi|kimi-cli|deepseek|deepseek-cli|glm|zai|minimax|crush|opencode|aider|goose|droid|cursor-agent|copilot|iflow|openhands|cline|ccr)$/;
const AGENT_WRAPPERS = /^(claude[-_][\w.-]+|[\w.-]+[-_]claude|kiro[-_]cli[-_][\w.-]+)$/;
const NOT_AGENTS = /\.(py|js|sh|json|md|txt|plist)$|hook|statusline|subagents?$|^claude-code-router-ui$/;
const FOUND = "side.launch.agents";

// Every command name on the machine's PATH, as its login shell sees it (so ~/.zshrc's PATH counts).
async function pathCommands(on) {
  const script = 'echo "$PATH" | tr ":" "\\n" | while read -r d; do [ -d "$d" ] && ls -1 "$d" 2>/dev/null; done';
  const r = await exec("sh", ["-c", `exec "\${SHELL:-sh}" -lc '${script}'`], { on, timeout: 15000 });
  return new Set(r.stdout.split("\n").map(l => l.trim()).filter(Boolean));
}

export async function findAgents(on) {
  const [known, names] = await Promise.all([
    knownAgents({ on }).catch(() => []),
    pathCommands(on).catch(() => new Set()),
  ]);
  const have = new Set(known.filter(a => a.installed).map(a => a.run?.[0]));
  const list = known.filter(a => a.installed).map(a => ({ key: a.key, name: a.name, icon: a.icon, tint: a.tint, run: a.run }));
  for (const name of [...names].sort()) {
    if (have.has(name) || NOT_AGENTS.test(name) || !(AGENT_NAMES.test(name) || AGENT_WRAPPERS.test(name))) continue;
    have.add(name);
    list.push({ key: name, name, icon: null, tint: false, run: [name] });
  }
  return list;
}

export function icon(name, size) {
  return svg(name.includes("/") ? name : `mods/workspace-chrome/${name}.svg`).size(size).flex_none();
}

export class SidebarMenu {
  constructor(options, cx) {
    this.options = options;
    this.at = 0;
    this.colors = false;
    this.focus = cx.focus_handle();
    this.focus.focus();
    if (options.menu === "launch") {
      this.launcher(cx);
      return;
    }
    if (options.menu === "branch") return;
    if (options.menu !== "space") {
      this.scroll = ScrollHandle.new();
      cx.spawn(async cx => {
        try { this.coreMachines = await coreMachines(); cx.notify(); } catch {}
      });
      return;
    }
    const space = spaces().find(s => s.id === options.space);
    const cwd = space && place(space, panes());
    if (!cwd) return;
    cx.spawn(async cx => {
      try {
        const on = space.machine;
        const [top, common] = await Promise.all([
          exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
          exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
        ]);
        if (top.code === 0 && common.code === 0) {
          this.git = common.stdout.replace(/\n$/, "") === `${top.stdout.replace(/\n$/, "")}/.git` ? "main" : "linked";
          cx.notify();
        }
      } catch {}
    });
  }

  // The arrow on a space: start an agent in it without typing its command.
  launcher(cx) {
    const space = spaces().find(s => s.id === this.options.space);
    const on = space?.machine ?? null;
    this.scroll = ScrollHandle.new();
    this.launchAgents = shared(FOUND)?.[on ?? ""] ?? null;
    cx.spawn(async cx => {
      try {
        this.launchAgents = await findAgents(on);
        setShared(FOUND, { ...(shared(FOUND) ?? {}), [on ?? ""]: this.launchAgents });
      } catch { this.launchAgents ??= []; }
      this.launchDone = true;
      cx.notify();
    });
  }

  launchItems() {
    const id = this.options.space;
    const start = argv => () => {
      closeOverlay(props().overlay);
      run("tab.new", argv ? { space: id, argv } : { space: id });
    };
    const items = [{ label: "Terminal", icon: "square-pen", action: start(null) }];
    for (const a of this.launchAgents ?? []) {
      items.push({ label: a.name, agent: a, action: start(a.run), hint: a.run[0] !== a.name.toLowerCase() ? a.run.join(" ") : "" });
    }
    if (!this.launchDone && !this.launchAgents) items.push({ label: "Procurando agentes…", icon: "clock", action: () => {} });
    return items;
  }

  machines() {
    const close = () => closeOverlay(props().overlay);
    const active = spaces().find(s => s.active)?.machine ?? null;
    const next = machinesFromSpaces();
    const names = new Set([...machines(), ...(this.coreMachines ?? [])].map(m => m.name).filter(Boolean));
    for (const remote of [...names].sort()) {
      if (!next.has(remote)) next.set(remote, null);
    }
    return [
      ...[...next].map(([name, space]) => ({
        label: name ?? "This computer", icon: name ? "server" : "monitor", checked: name === active,
        action: () => {
          close();
          if (space) run("space.select", { id: space.id });
          else run("space.new", { machine: name ?? "" });
        },
      })),
      { label: "Add machine", icon: "plus", action: () => { close(); run("mod.open", { name: "machine-add" }); } },
      { label: "Manage machines", icon: "settings", action: () => { close(); run("app.settings", { section: "machines" }); } },
    ];
  }

  spaceItems() {
    const { space: id } = this.options;
    const command = (label, icon, name) => ({ label, icon, hint: formatShortcut(keys().find(b => b.section === "global"
      && (b.action === name || b.action === `${name}:${id}`))?.keys, window()?.platform === "macos"), action: () => {
      closeOverlay(props().overlay);
      run(name, { id });
    } });
    const worktree = (label, action) => ({ label, icon: "git-branch", action: () => {
      closeOverlay(props().overlay);
      openOverlay({ mod: "my-worktree", kind: "dialog",
        ...(action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }),
        props: { space: id, action } });
    } });
    return [
      command("Rename", "square-pen", "space.rename"),
      ...(this.git ? [worktree("New worktree", "new"), worktree("Open worktree", "open")] : []),
      ...(this.git === "linked" ? [worktree("Remove worktree", "remove")] : []),
      { label: "Color", icon: "circle-check", action: () => { this.colors = !this.colors; this.colorAt = -1; } },
      { ...command("Close", "x", "space.close"), separated: true },
    ];
  }

  // Right-click on a branch (or on a repo row): new session, new branch, hide the branch's view.
  branchItems() {
    const { space, branch } = this.options;
    const close = () => closeOverlay(props().overlay);
    const dialog = extra => () => { close(); openOverlay({ mod: "my-branch-menu", kind: "dialog", width: 480, height: 460, props: { space, ...extra } }); };
    const hidden = (shared("tree.hidden") ?? []).filter(k => k.startsWith(`${space}|`));
    return [
      ...(branch ? [{ label: "Nova sessão nesta branch", icon: "mods/my-side/icons/bot.svg", action: dialog({ branch }) }] : []),
      { label: "Nova sessão em outra branch…", icon: "mods/my-side/icons/git-branch.svg", action: dialog({}) },
      ...(branch ? [{ label: `Nova branch a partir de ${branch.length > 18 ? branch.slice(0, 17) + "…" : branch}`, icon: "mods/my-side/icons/git-fork.svg", action: dialog({ newBranch: true, from: branch }) }] : []),
      { label: branch ? "Nova branch a partir da principal…" : "Nova branch…", icon: "mods/my-side/icons/git-branch-plus.svg", action: dialog({ newBranch: true }) },
      ...(branch ? [{ label: "Fechar visualização da branch", icon: "mods/my-side/icons/eye-off.svg", separated: true, action: () => {
        close();
        setShared("tree.hidden", [...new Set([...(shared("tree.hidden") ?? []), `${space}|${branch}`])]);
      } }] : []),
      ...(hidden.length ? [{ label: `Mostrar branches ocultas (${hidden.length})`, icon: "mods/my-side/icons/eye.svg", separated: !branch, action: () => {
        close();
        setShared("tree.hidden", (shared("tree.hidden") ?? []).filter(k => !k.startsWith(`${space}|`)));
      } }] : []),
    ];
  }

  chooseColor(token) {
    const id = this.options.space;
    if (spaces().some(s => s.id === id)) setShared("space.colors", { ...(shared("space.colors") ?? {}), [id]: token });
    closeOverlay(props().overlay);
  }

  render(t) {
    const menu = this.options.menu === "space" ? this.spaceItems() : this.options.menu === "branch" ? this.branchItems() : this.options.menu === "launch" ? this.launchItems() : this.machines();
    const selected = shared("space.colors")?.[this.options.space] ?? DEFAULT_COLOR;
    return v_flex().id("sheet-side-menu").track_focus(this.focus).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .when(Boolean(this.scroll) && menu.length > 9, el => el.h(300).overflow_y_scrollbar().mode("hover").track_scroll(this.scroll))
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          if (this.colors) { this.colors = false; this.colorAt = -1; }
          else closeOverlay(props().overlay);
        } else if (e.key === "up" || e.key === "down") {
          this.colorAt = -1;
          this.at = (this.at + (e.key === "down" ? 1 : menu.length - 1)) % menu.length;
          this.scroll?.scroll_to_item(this.at);
        } else if (this.colors && (e.key === "left" || e.key === "right")) {
          const count = PALETTE.length;
          this.colorAt = this.colorAt < 0 ? (e.key === "right" ? 0 : count - 1)
            : (this.colorAt + (e.key === "right" ? 1 : count - 1)) % count;
        } else if (e.key === "enter") {
          if (this.colors && this.colorAt >= 0) this.chooseColor(PALETTE[this.colorAt][0]);
          else menu[this.at]?.action();
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(menu.flatMap((item, i) => {
        const color = item.label === "Color";
        const row = h_flex().id(`menu-item-${i}`).h(31).px(8).gap(9).rounded(7).items_center().flex_none()
          .text_color(t.foreground).when(i === this.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
          .on_click((_e, cx) => {
            this.at = i;
            item.action();
            cx.notify();
          })
          .child(item.agent ? (item.agent.icon
            ? (item.agent.tint ? svg(item.agent.icon).size(14).flex_none().text_color(t.foreground) : image(item.agent.icon).size(14).flex_none())
            : icon("square-pen", 14).text_color(t.muted)) : icon(item.icon, 14).text_color(t.muted))
          .child(div().flex_1().truncate().child(item.label))
          .when(Boolean(item.hint), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(item.hint)))
          .when(item.checked, el => el.child(icon("check", 14)))
          .when(color, el => el.child(icon(`chevron-${this.colors ? "down" : "right"}`, 11).text_color(t.dim)));
        if (item.separated) return [v_flex().flex_none().child(div().mx(7).my(4).h(1).bg(t.border)).child(row)];
        if (!color || !this.colors) return [row];
        return [row, h_flex().h(33).px(6).gap(3).items_center().children(PALETTE.map(([token, name], j) =>
          h_flex().id(`swatch-${token}`).size(28).items_center().justify_center().rounded(5)
            .tooltip(name).cursor_pointer().hover(s => s.bg(t.hover))
            .when(j === this.colorAt, el => el.bg(t.selected))
            .on_click(() => this.chooseColor(token))
            .child(h_flex().size(16).items_center().justify_center().rounded(4).bg(markFill(t, token))
              .when(token === selected, el => el.child(icon("check", 11).text_color(t.chrome))))))];
      }));
  }
}

function machinesFromSpaces() {
  const result = new Map([[null, null]]);
  for (const space of spaces()) {
    const name = space.machine ?? null;
    if (!result.get(name) || space.active) result.set(name, space);
  }
  return result;
}
