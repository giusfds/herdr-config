// The sidebar as one tree: repo (a space) → branch → agent → its subagents.
// A repo is ONE space; each branch's agents are tabs in it whose folder is that branch's checkout.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, panes, spaces, terminals, focused, run, openOverlay, setAgentOrder, shared } from "herdr";
import { AgentList } from "./agents.js";
import { clean, mark, urgency, helperChoices } from "./agent-util.js";
import { icon } from "./menus.js";
import { clashes } from "./trees.js";

const menuAt = (space, branch) => openOverlay({ mod: "my-side", kind: "popup", width: 262, height: branch ? 206 : 128, props: { menu: "branch", space, branch } });
const BRANCH = "mods/workspace-chrome/branch.svg";
const top = (list, pick = x => x) => list.reduce((best, x) => urgency(pick(x)) > urgency(best) ? pick(x) : best, null);

export class TreeList extends AgentList {
  toggle(id, cx) { this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id); cx.notify(); }

  repoRow(t, sp, open, status, hasGit) {
    const plus = h_flex().id(`tree-plus-${sp.id}`).size(24).flex_none().items_center().justify_center().rounded(6)
      .text_color(t.dim).hover(s => s.bg(t.selected).text_color(t.foreground)).cursor_pointer()
      .tooltip(hasGit ? "Nova sessão: escolher branch e agente" : "Novo terminal")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (hasGit) openOverlay({ mod: "my-branch-menu", kind: "dialog", width: 480, height: 460, props: { space: sp.id } });
        else run("tab.new", { space: sp.id });
      })
      .child(icon("plus", 14));
    return h_flex().id(`tree-repo-${sp.id}`).h(28).px(8).gap(7).mt(4).rounded(7).flex_none().items_center()
      .hover(s => s.bg(t.hover)).cursor_pointer()
      .on_click((_e, cx) => this.toggle(`repo-${sp.id}`, cx))
      .on_mouse_down("right", () => menuAt(sp.id))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.dim).child(sp.name))
      .when(!open && status && status !== "idle", el => el.child(mark(t, status, true)))
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(12).text_color(t.dim))
      .child(plus);
  }

  branchRow(t, sp, name, count, open, status) {
    return h_flex().id(`tree-br-${sp.id}-${name}`).h(28).pl(16).pr(8).gap(7).rounded(7).flex_none().items_center()
      .hover(s => s.bg(t.hover)).cursor_pointer()
      .on_click((_e, cx) => this.toggle(`br-${sp.id}-${name}`, cx))
      .on_mouse_down("right", () => menuAt(sp.id, name))
      .child(div().w(10).h(14).flex_none().border_l(1.5).border_color(t.input).border_b(1.5).rounded_bl(5).mt(-6))
      .child(svg(BRANCH).size(12).flex_none().text_color(t.accent))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(name))
      .when(!open, el => el.child(div().text_size(11).text_color(t.dim).child(String(count))))
      .when(!open && status && status !== "idle", el => el.child(mark(t, status, true)));
  }

  termRow(t, p) {
    return h_flex().id(`tree-term-${p.pane}`).h(26).pl(36).pr(8).gap(7).rounded(7).flex_none().items_center()
      .when(p.focused, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
      .on_click(() => run("pane.focus", { pane: p.pane }))
      .child(svg("icons/shell.svg").size(12).text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child("terminal"));
  }

  rows(t, rail) {
    if (rail) return super.rows(t, rail);
    const all = terminals();
    const list = agents();
    const ps = panes();
    this.paneInfo = new Map(); // the branch is a row of its own here: no chip on the agent
    this.clash = clashes(this.trees, list);
    const { listed, helpers } = this.helperMap(list, all);
    const nested = new Set([...helpers.values()].flatMap(ks => ks.map(k => k.terminal.address)));
    const now = Date.now();
    this.track(list, now);
    const visible = list.filter(a => !nested.has(a.address));
    const shown = focused()?.agent;
    const choices = helperChoices();
    setAgentOrder(visible.map(a => a.address));
    const byPane = new Map(list.map(a => [a.pane, a]));
    const out = [];
    for (const sp of spaces()) {
      const tabs = new Set(sp.tabs.map(x => x.id));
      const mine = ps.filter(p => tabs.has(p.tab) && p.terminal);
      const hasGit = mine.some(p => p.branch);
      const groups = new Map();
      for (const p of mine) {
        const a = byPane.get(p.pane);
        if (a && nested.has(a.address)) continue;
        if (!a && (p.program?.agent || p.status)) continue;
        const key = p.branch ?? "";
        if (!groups.has(key)) groups.set(key, { agents: [], terms: [] });
        (a ? groups.get(key).agents : groups.get(key).terms).push(a ?? p);
      }
      const spStatus = top([...groups.values()].flatMap(g => g.agents), a => a.status);
      if (![...groups.values()].some(g => g.agents.length)) continue; // no agent, no repo/branch rows
      const open = !this.folded.has(`repo-${sp.id}`);
      out.push(this.repoRow(t, sp, open, spStatus, hasGit));
      if (!open) continue;
      const hiddenKeys = shared("tree.hidden") ?? [];
      for (const [branch, g] of groups) {
        if (!g.agents.length) continue;
        // A hidden branch stays hidden until an agent in it needs you.
        if (branch && hiddenKeys.includes(`${sp.id}|${branch}`) && !g.agents.some(a => a.status === "blocked")) continue;
        const id = `br-${sp.id}-${branch}`;
        const bopen = !this.folded.has(id);
        if (branch) out.push(this.branchRow(t, sp, branch, g.agents.length + g.terms.length, bopen, top(g.agents, a => a.status)));
        if (!bopen) continue;
        // Agents hang from their branch: a guide line down from it, and a deeper indent than the branch icon.
        const wrap = el => branch
          ? div().flex_none().ml(38).pl(10).border_l(1.5).border_color(t.input).child(el)
          : div().flex_none().child(el);
        for (const a of g.agents) {
          const kids = helpers.get(a.address) ?? [];
          const forced = kids.some(k => k.status === "blocked");
          const folded = (choices[a.address] ?? false) && !forced;
          out.push(wrap(this.row(t, a, { label: clean(a.title) || a.program?.name || "agent", detail: null }, kids, now, false, folded, forced)));
          if (!folded) for (const k of kids) out.push(wrap(this.subRow(t, a.address, k, shown, listed, false)));
        }
      }
    }
    return out;
  }
}
