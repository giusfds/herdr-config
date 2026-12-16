// "+" on a repo row of the sidebar tree: pick an existing branch or create one, then the agent.
// props: { space } (the repo's space). The branch gets a git worktree (unless it is already
// checked out somewhere, then that folder is used) and the agent opens as a tab IN THAT SPACE.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, exec, home, appHome, readTextFile, knownAgents } from "herdr";

const git = async (cwd, args, timeout) => {
  const r = await exec("git", args, { cwd, ...(timeout ? { timeout } : {}) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? r.stdout ?? "").trim() };
};
const slug = b => b.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "branch";

async function worktreesRoot() {
  const raw = await readTextFile(`${appHome()}/settings.json`);
  const dir = (raw === null ? {} : JSON.parse(raw))?.worktrees?.directory ?? "~/.herdr/worktrees";
  return (dir === "~" || dir.startsWith("~/") ? home().replace(/\/$/, "") + dir.slice(1) : dir).replace(/\/+$/, "");
}

export default class BranchMenu extends View {
  init(_props, cx) {
    this.space = spaces().find(s => s.id === props()?.space) ?? spaces().find(s => s.active);
    this.stage = "branch"; // "branch" | "agent"
    this.filter = "";
    this.task = "";
    this.at = 0;
    this.branches = null; // [{ name, path, current }]
    this.agents = [];
    this.error = "";
    this.busy = false;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.input = InputState.new({ placeholder: props()?.from ? `nome da nova branch (sai de ${props().from})` : "filtrar branches ou digitar o nome de uma nova" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); this.at = 0; this.error = ""; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.accept(cx));
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.taskInput = InputState.new({ placeholder: "tarefa para o agente (opcional)" });
    this.taskInput.on("change", (_e, cx) => { this.task = this.taskInput.value(); cx.notify(); });
    this.taskInput.on("submit", (_e, cx) => { const a = this.agentRows()[this.at]; if (a) this.start(a, cx); });
    this.taskInput.on("focus", (_e, cx) => { this.taskFocused = true; cx.notify(); });
    this.taskInput.on("blur", (_e, cx) => { this.taskFocused = false; cx.notify(); });
    cx.spawn(async cx => {
      try {
        const at = panes().find(p => p.cwd && this.space?.tabs.some(t => t.id === p.tab))?.cwd || this.space?.folder;
        const top = await git(at, ["rev-parse", "--show-toplevel"]);
        if (!top.ok) throw new Error("Esta pasta não está num repositório git.");
        const common = await git(at, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
        this.main = common.out.endsWith("/.git") ? common.out.slice(0, -5) : common.out;
        this.repoName = this.main.split("/").pop();
        const [refs, list] = await Promise.all([
          git(this.main, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/heads"]),
          git(this.main, ["worktree", "list", "--porcelain"]),
        ]);
        const where = new Map();
        for (const block of list.out.split(/\n\n+/)) {
          const lines = block.split("\n");
          const path = lines.find(l => l.startsWith("worktree "))?.slice(9);
          const br = lines.find(l => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "");
          if (path && br) where.set(br, path);
        }
        this.branches = refs.out.split("\n").filter(Boolean).map(name => ({ name, path: where.get(name) ?? null }));
        this.root = await worktreesRoot();
        const want = props()?.branch;
        const hit = want && this.branches.find(b => b.name === want);
        if (hit) { this.pick = hit; this.stage = "agent"; this.at = 0; this.stageAt = Date.now(); cx.timer.after(80, () => this.taskInput.focus()); }
        else if (props()?.newBranch) this.at = this.branchRows().length - 1;
      } catch (e) { this.error = String(e.message ?? e); this.branches = []; }
      cx.notify();
      cx.timer.after(80, () => this.input.focus());
    });
    cx.spawn(async cx => {
      try { this.agents = (await knownAgents({ on: this.space?.machine })).filter(a => a.installed); } catch {}
      cx.notify();
    });
  }

  close() { closeOverlay(props().overlay); }

  // Rows of stage 1: matching branches, then "create".
  branchRows() {
    const f = this.filter.trim().toLowerCase();
    const rows = (this.branches ?? []).filter(b => !f || b.name.toLowerCase().includes(f)).map(b => ({ kind: "branch", ...b }));
    const exact = (this.branches ?? []).some(b => b.name === this.filter.trim());
    rows.push({ kind: "new", name: this.filter.trim(), exact });
    return rows;
  }
  agentRows() { return [{ key: "terminal", name: "Terminal", run: null }, ...this.agents]; }

  accept(cx) {
    if (this.stage === "branch") {
      const row = this.branchRows()[this.at];
      if (!row) return;
      if (row.kind === "new" && !row.name) { this.error = "Digite o nome da nova branch."; return cx.notify(); }
      this.pick = row.kind === "new" ? { name: row.name, path: null, fresh: true } : row;
      this.stage = "agent"; this.at = 0; this.stageAt = Date.now();
      cx.notify();
      cx.timer.after(80, () => this.taskInput.focus());
    } else {
      const a = this.agentRows()[this.at];
      if (a) this.start(a, cx);
    }
  }

  start(agent, cx) {
    if (this.busy) return;
    this.busy = true; this.error = ""; cx.notify();
    cx.spawn(async cx => {
      try {
        let path = this.pick.path;
        if (!path) {
          path = `${this.root}/${this.repoName}/${slug(this.pick.name)}`;
          const add = this.pick.fresh ? ["worktree", "add", "-b", this.pick.name, path, props()?.from || "HEAD"] : ["worktree", "add", path, this.pick.name];
          const r = await git(this.main, add, 600000);
          if (!r.ok) throw new Error(r.err || "git worktree add falhou.");
        }
        const task = this.task.trim();
        run("tab.new", { space: this.space.id, folder: path, ...(agent.run ? { argv: agent.run } : {}), ...(task && agent.run ? { task } : {}) });
        this.close();
      } catch (e) { this.error = String(e.message ?? e); this.busy = false; cx.notify(); }
    });
  }

  key(e, cx) {
    if (e.key === "escape") {
      if (this.stage === "agent") { this.stage = "branch"; this.at = 0; cx.notify(); cx.timer.after(50, () => this.input.focus()); return; }
      return this.close();
    }
    const n = (this.stage === "branch" ? this.branchRows() : this.agentRows()).length;
    if ((e.key === "down" || e.key === "up") && n) {
      this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
      cx.stop_propagation(); return cx.notify();
    }
    if (this.stage === "agent" && /^[1-9]$/.test(e.key) && !this.taskFocused) {
      const a = this.agentRows()[Number(e.key) - 1];
      if (a) this.start(a, cx);
    }
  }

  line(t, id, selected, icon, label, hint, onClick, stage) {
    return h_flex().id(id).h(30).px(9).gap(9).rounded(7).items_center().flex_none()
      .when(selected, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
      .on_click((e, cx2) => { if (stage !== this.stage || Date.now() - (this.stageAt ?? 0) < 350) return; onClick(e, cx2); }).child(icon)
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(label))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(hint));
  }

  input_(t, state, focused) {
    return Input.new(state).h(32).px(10).items_center().rounded(6).border(1)
      .border_color(focused ? t.accent : t.input).bg(t.background).text_color(t.foreground);
  }

  render(cx) {
    const t = theme();
    const branchIcon = () => svg("mods/workspace-chrome/branch.svg").size(13).text_color(t.dim);
    let body;
    if (this.stage === "branch") {
      const rows = this.branchRows();
      body = rows.map((r, i) => r.kind === "branch"
        ? this.line(t, `br-${r.name}`, i === this.at, branchIcon(), r.name, r.path ? (r.path === this.main ? "checkout principal" : "worktree") : "", () => { this.at = i; this.accept(cx); }, "branch")
        : this.line(t, "br-new", i === this.at, div().w(13).text_color(t.accent).child("+"),
          r.name ? `Criar nova branch “${r.name}”` : "Criar nova branch…", r.exact ? "já existe" : "", () => { this.at = i; this.accept(cx); }, "branch"));
    } else {
      body = this.agentRows().map((a, i) => this.line(t, `ag-${a.key}`, i === this.at,
        a.key === "terminal" ? svg("icons/shell.svg").size(14) : a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14),
        a.name, i < 9 ? String(i + 1) : "", () => { this.at = i; this.start(a, cx); }, "agent"));
    }
    return v_flex().id("branch-menu").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(14).gap(8).bg(t.popover).text_size(13)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().font_semibold().text_color(t.foreground).child(this.stage === "branch" ? (props()?.from && this.stage === "branch" ? `Nova branch a partir de ${props().from}` : `Nova sessão em ${this.repoName ?? this.space?.name ?? ""}`) : `Agente em ${this.pick.name}${this.pick.fresh && props()?.from ? ` (de ${props().from})` : ""}`))
        .child(div().text_size(11).text_color(t.dim).child(this.stage === "branch" ? "escolha a branch" : "escolha o agente")))
      .child(this.stage === "branch" ? this.input_(t, this.input, this.inputFocused) : this.input_(t, this.taskInput, this.taskFocused))
      .when(this.branches === null, el => el.child(div().text_color(t.dim).child("Lendo branches…")))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().gap(1).children(body))
      .when(Boolean(this.error), el => el.child(div().text_color(t.blocked).child(this.error)))
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).gap(6)
        .child(this.busy ? "criando worktree…" : this.stage === "branch" ? "↑↓ navegar · ↵ escolher · esc fechar" : "↵ iniciar · esc voltar"));
  }
}
