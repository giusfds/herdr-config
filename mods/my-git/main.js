// Git for the focused folder. props.summary: the sidebar strip (branch, changed files, push/pull).
// Otherwise the dialog it opens: review each hunk like `git add -p` (Aprovar / Pular / Desfazer),
// see every file's diff, commit only what was approved, pull and push.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, Popover } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, theme, settings, window, props, openOverlay, checking, appHome } from "herdr";

// Reads that write nothing under .git, so a folder watch elsewhere does not loop.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
const MAX_ROWS = 2000;
// Never wait on a password prompt nobody can see.
const NETWORK = ["GIT_TERMINAL_PROMPT=0", "GIT_SSH_COMMAND=ssh -o BatchMode=yes"];

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const where = () => JSON.stringify(location());

// `git status --porcelain=v2 --branch -z`: branch, ahead/behind and each file's staged (x) and unstaged (y) state.
async function readStatus(cwd, on) {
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

const untab = text => text.replace(/[^\t]*\t/g, s => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

// Numbers each line of one hunk.
function hunkRows(lines) {
  let old = 0, next = 0;
  return lines.map(line => {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (m) { old = +m[1]; next = +m[2]; return { kind: "@", text: line }; }
    const kind = line[0], text = untab(line.slice(1)) || " ";
    if (kind === "-") return { kind, number: old++, text };
    if (kind === "+") return { kind, number: next++, text };
    if (kind === " ") { old++; return { kind, number: next++, text }; }
    return { kind: "", text: line };
  });
}

// One file's `git diff` -> hunks, each with the patch that stages (or unstages) just it.
export function parseDiff(out) {
  const lines = out.replace(/\n$/, "").split("\n"), first = lines.findIndex(l => l.startsWith("@@"));
  if (first < 0) return [];
  const header = lines.slice(0, first), hunks = [];
  for (const l of lines.slice(first)) { if (l.startsWith("@@")) hunks.push([l]); else hunks.at(-1).push(l); }
  return hunks.map(h => ({ rows: hunkRows(h), patch: [...header, ...h].join("\n") + "\n" }));
}

// `git for-each-ref refs/heads refs/remotes`: local branches, then remote ones nobody has locally yet (origin/HEAD skipped).
function parseBranches(out) {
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

const plural = (n, one, many) =>`${n} ${n === 1 ? one : many}`;
const pending = f => f.y !== ".";
const approved = f => f.x !== "." && !f.fresh;

// Same Material icon as the Files panel (its table, read once: mods can't import each other).
let ICONS = null;
readTextFile(`${appHome()}/mods/my-files/icons.js`).then(t => { ICONS = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }).catch(() => {});
function fileIcon(path) {
  if (!ICONS) return "mods/my-files/file.svg";
  const n = path.split("/").pop().toLowerCase();
  let icon = ICONS.fileNames[n];
  for (let i = n.indexOf("."); !icon && i !== -1; i = n.indexOf(".", i + 1)) icon = ICONS.fileExtensions[n.slice(i + 1)];
  return `mods/my-files/material/${icon ?? ICONS.file}.svg`;
}

export default class Git extends View {
  init(_props, cx) {
    this.summaryMode = props()?.summary === true;
    this.status = null; this.hunks = []; this.skipped = new Set(); this.message = "";
    this.branches = null; this.branchOpen = false;
    if (checking()) return;
    if (!this.summaryMode) {
      this.input = InputState.new({ placeholder: "Mensagem do commit" });
      this.input.on("change", (_e, cx) => { this.message = this.input.value(); cx.notify(); });
      this.input.on("submit", (_e, cx) => this.commit(cx, false));
    }
    this.refresh(cx);
    cx.timer.every(this.summaryMode ? 5000 : 3000, cx => { if (window()?.active !== false && !this.busy) this.refresh(cx); });
    // Behind only knows what the last fetch saw: fetch quietly every 5 minutes (and when the dialog opens).
    if (!this.summaryMode) this.fetch(cx);
    else cx.timer.every(300000, cx => { if (window()?.visible) this.fetch(cx); });
  }

  refresh(cx) {
    if (this.loading) return;
    const key = where(), { cwd, on } = location();
    if (key !== this.key) { this.key = key; this.sel = null; this.hunks = []; this.skipped.clear(); }
    this.loading = true;
    cx.spawn(async cx => {
      try {
        const s = await readStatus(cwd, on);
        if (key !== this.key) return;
        const changed = JSON.stringify(s) !== JSON.stringify(this.status);
        this.status = s;
        if (!this.summaryMode && (changed || this.reload)) { this.reload = false; await this.loadDiff(); }
      } catch (e) { this.note = String(e); }
      finally { this.loading = false; cx.notify(); }
    });
  }

  fetch(cx) {
    cx.spawn(async cx => {
      const { cwd, on } = location();
      if (!cwd) return;
      try { await exec("env", [...NETWORK, "git", "fetch", "--quiet", "--no-tags"], { cwd, on, timeout: 30000 }); } catch {}
      this.refresh(cx);
    });
  }

  // The selected file's hunks: unstaged ones to approve, or staged ones to undo.
  async loadDiff() {
    const s = this.status;
    if (!s) { this.hunks = []; return; }
    const list = this.sel?.staged ? s.files.filter(approved) : s.files.filter(pending);
    if (!this.sel || !list.some(f => f.path === this.sel.path)) {
      const next = s.files.find(pending) ?? s.files.find(approved);
      this.sel = next ? { path: next.path, staged: !pending(next) } : null;
    }
    if (!this.sel) { this.hunks = []; return; }
    const file = s.files.find(f => f.path === this.sel.path);
    if (file.fresh && !this.sel.staged) {
      const text = await readTextFile(`${s.root}/${file.path}`, { on: s.on }).catch(() => null);
      const lines = text == null || text.includes("\0") ? null : text.replace(/\n$/, "").split("\n").slice(0, MAX_ROWS);
      this.hunks = lines ? [{ rows: hunkRows([`@@ -0,0 +1,${lines.length} @@ arquivo novo`, ...lines.map(l => "+" + l)]), patch: null }] : [];
      this.binary = !lines;
      return;
    }
    const r = await exec("git", [...READ, "diff", ...(this.sel.staged ? ["--cached"] : []), "--no-color", "--no-ext-diff", "--", file.path], { cwd: s.root, on: s.on });
    this.hunks = r.code === 0 ? parseDiff(r.stdout) : [];
    this.binary = r.code === 0 && !this.hunks.length;
  }

  // Runs one change, then reads everything again. args: git arguments, or { patch, reverse } to (un)stage a hunk.
  act(cx, label, work) {
    const s = this.status;
    if (!s || this.busy) return;
    this.busy = label; this.note = null;
    cx.spawn(async cx => {
      try {
        const r = await work(s);
        if (r.code !== 0) this.note = `${label}: ${(r.stderr || r.stdout).trim()}`;
      } catch (e) { this.note = `${label}: ${e}`; }
      this.busy = null;
      this.reload = true;
      this.refresh(cx);
      cx.notify();
    });
    cx.notify();
  }

  git(s, args, timeout) { return exec("git", args, { cwd: s.root, on: s.on, timeout }); }
  // index: stage (or with reverse, unstage); worktree + reverse: discard the change from the file itself.
  apply(s, patch, reverse, worktree = false) {
    return exec("sh", ["-c", `printf '%s' "$1" | git apply ${worktree ? "" : "--cached "}--whitespace=nowarn ${reverse ? "-R " : ""}-`, "sh", patch], { cwd: s.root, on: s.on });
  }

  // First click arms the button for 4 s; only a second click discards.
  discard(cx, key, work) {
    if (this.arming !== key) {
      this.arming = key;
      cx.timer.after(4000, cx => { if (this.arming === key) { this.arming = null; cx.notify(); } });
      return cx.notify();
    }
    this.arming = null;
    this.act(cx, "Descartar", work);
  }

  approveFile(cx, path) { this.act(cx, "Aprovar", s => this.git(s, ["add", "--", path])); }
  undoFile(cx, path) {
    this.act(cx, "Desfazer", async s => {
      const r = await this.git(s, ["restore", "--staged", "--", path]);
      return r.code === 0 ? r : this.git(s, ["rm", "--cached", "-q", "--", path]); // no commits yet: no HEAD to restore from
    });
  }

  // Read on each open, so a fetch shows up.
  loadBranches(cx) {
    const s = this.status;
    if (!s) return;
    this.branches = null;
    cx.spawn(async cx => {
      try {
        const r = await this.git(s, ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"]);
        this.branches = r.code === 0 ? parseBranches(r.stdout) : [];
        if (r.code !== 0) this.note = `Branches: ${r.stderr.trim()}`;
      } catch (e) { this.note = `Branches: ${e}`; this.branches = []; }
      cx.notify();
    });
  }

  // git switch keeps uncommitted changes that don't clash; a remote-only name becomes a tracking branch.
  switchBranch(cx, name) {
    this.branchOpen = false;
    if (name === this.status?.branch) return cx.notify();
    this.act(cx, "Trocar", s => this.git(s, ["switch", name]));
  }

  commit(cx, andPush) {
    const message = this.message.trim();
    if (!message || !this.status?.files.some(approved)) return;
    this.act(cx, "Commit", async s => {
      const r = await this.git(s, ["commit", "-q", "-m", message]);
      if (r.code === 0) { this.message = ""; this.input.set_value(""); }
      return r.code === 0 && andPush ? this.push(s) : r;
    });
  }

  // ✨: Claude Code (headless, no tools, Haiku) writes the message from the approved diff,
  // in the style and language of this repo's recent commits. It only fills the field.
  suggest(cx) {
    const s = this.status;
    if (!s || this.suggesting || !s.files.some(approved)) return;
    this.suggesting = true; this.note = null;
    const prompt = "Escreva a mensagem de commit para o diff aprovado abaixo. Siga o estilo e a língua dos commits recentes "
      + "(formato, prefixos como feat:/fix:, escopo, idioma). Sem commits recentes: português, no imperativo. "
      + "Responda só com UMA linha de até 72 caracteres, sem aspas, sem markdown, sem explicação.";
    const script = 'CLAUDE=$(command -v claude || echo "$HOME/.local/bin/claude"); '
      + '{ echo "Commits recentes:"; git log --format=%s -10 2>/dev/null; echo; echo "Diff aprovado:"; '
      + 'git diff --cached --no-color --no-ext-diff --stat; git diff --cached --no-color --no-ext-diff | head -c 60000; } '
      + '| "$CLAUDE" -p --model haiku --tools "" --no-session-persistence "$1"';
    cx.spawn(async cx => {
      try {
        const r = await exec("sh", ["-c", script, "sh", prompt], { cwd: s.root, on: s.on, timeout: 90000 });
        const line = r.stdout.trim().split("\n").find(l => l.trim())?.trim().replace(/^["'`]+|["'`]+$/g, "");
        if (r.code !== 0 || !line) this.note = `IA: ${(r.stderr || r.stdout || "sem resposta").trim().slice(0, 300)}`;
        else { this.message = line; this.input.set_value(line); }
      } catch (e) { this.note = `IA: ${e}`; }
      this.suggesting = false;
      cx.notify();
    });
    cx.notify();
  }

  push(s) {
    const args = s.upstream ? ["push"] : ["push", "-u", "origin", "HEAD"];
    return exec("env", [...NETWORK, "git", ...args], { cwd: s.root, on: s.on, timeout: 120000 });
  }

  // ---- sidebar strip ----

  syncText(s, t) {
    if (!s.upstream) return [{ text: "sem remoto", color: t.dim }];
    const out = [];
    if (s.ahead) out.push({ text: `↑${s.ahead} p/ push`, color: t.accent });
    if (s.behind) out.push({ text: `↓${s.behind} p/ pull`, color: t.done });
    return out.length ? out : [{ text: "em dia", color: t.dim }];
  }

  summary(t) {
    const s = this.status;
    const open = () => openOverlay({ mod: "my-git", kind: "dialog", width: 1100, height: 720 });
    const root = div().id("git-summary-root").size_full().on_size_change((size, cx) => { this.width = size.width / settings().zoom; cx.notify(); });
    if (!s) return root.flex().items_center().px(16).border_t(1).border_color(t.border).text_size(11.5).text_color(t.dim)
      .child(div().truncate().child(this.loading && !this.key ? "" : "Pasta sem git"));
    const n = s.files.length;
    if ((this.width ?? 300) < 160) return root.flex().items_center().justify_center().border_t(1).border_color(t.border)
      .child(h_flex().id("git-summary").gap(3).px(4).py(3).rounded(6).items_center().cursor_pointer().hover(st => st.bg(t.hover))
        .text_size(11).text_color(n ? t.done : t.dim).tooltip(`${s.branch ?? "detached"} · ${plural(n, "arquivo modificado", "arquivos modificados")}`)
        .on_click(open).child(svg("mods/workspace-chrome/branch.svg").size(13)).when(n > 0, el => el.child(String(n))));
    return root.flex().items_center().px(8).border_t(1).border_color(t.border)
      .child(v_flex().id("git-summary").flex_1().min_w(0).px(8).py(4).gap(2).rounded(7).cursor_pointer()
        .hover(st => st.bg(t.hover)).tooltip("Abrir mudanças (diff, aprovar, commit)").on_click(open)
        .child(h_flex().gap(6).items_center().text_size(12.5).text_color(t.foreground)
          .child(svg("mods/workspace-chrome/branch.svg").size(12).flex_none().text_color(t.dim))
          .child(div().min_w(0).truncate().child(s.branch ?? "detached")))
        .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim).min_w(0)
          .child(div().flex_none().text_color(n ? t.foreground : t.dim).child(n ? plural(n, "modificado", "modificados") : "nada modificado"))
          .children(this.syncText(s, t).map(x => div().flex_none().text_color(x.color).child(`· ${x.text}`)))));
  }

  // ---- dialog ----

  button(t, id, label, action, { primary = false, danger = false, enabled = true, tip } = {}) {
    return div().id(id).h(28).px(11).flex().flex_none().items_center().rounded(7).text_size(12).font_family(settings().ui_font ?? "Geist")
      .when(primary, el => el.bg(enabled ? t.solid : t.raised).text_color(enabled ? t.solid_foreground : t.dim))
      .when(danger, el => el.bg(t.ansi1).text_color("#ffffff"))
      .when(!primary && !danger, el => el.border_1().border_color(t.border).text_color(enabled ? t.foreground : t.dim))
      .when(enabled, el => el.cursor_pointer().hover(s => s.opacity(0.85)).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
      .when(Boolean(tip), el => el.tooltip(tip)).child(label);
  }

  fileRow(t, f, staged) {
    const parts = f.path.split("/"), name = parts.pop();
    const on = this.sel?.path === f.path && Boolean(this.sel?.staged) === staged;
    const letter = f.conflict ? "U" : f.fresh ? "N" : (staged ? f.x : f.y);
    const color = letter === "D" || letter === "U" ? t.ansi1 : letter === "N" || letter === "A" ? t.ansi2 : t.done;
    return h_flex().id(`file-${staged ? "s" : "p"}-${f.path}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7).cursor_pointer()
      .when(on, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => { this.sel = { path: f.path, staged }; this.skipped.clear(); this.reload = true; this.refresh(cx); })
      .child(div().w(12).flex_none().text_size(11).font_medium().text_color(color).child(letter))
      .child(image(fileIcon(f.path)).size(16).flex_none())
      .child(h_flex().flex_1().min_w(0).child(div().min_w(0).truncate().child(name))
        .when(parts.length > 0, el => el.child(div().ml(6).min_w(0).truncate().text_size(11).text_color(t.dim).child(parts.join("/")))))
      .child(div().id(`file-act-${staged ? "s" : "p"}-${f.path}`).flex_none().px(6).rounded(5).text_size(11.5)
        .text_color(staged ? t.muted : t.ansi2).hover(s => s.bg(t.hover)).cursor_pointer()
        .tooltip(staged ? "Tirar dos aprovados" : "Aprovar o arquivo inteiro")
        .on_click((_e, cx) => { cx.stop_propagation(); staged ? this.undoFile(cx, f.path) : this.approveFile(cx, f.path); })
        .child(staged ? "↩" : "✓"));
  }

  section(t, title, count, extra) {
    return h_flex().h(30).flex_none().px(8).mt(4).items_center().gap(6).text_size(11.5).font_medium().text_color(t.dim)
      .child(title).child(div().text_color(t.dim).opacity(0.8).child(String(count))).child(div().flex_1()).when(Boolean(extra), el => el.child(extra));
  }

  row({ kind, number, text }, t, dim) {
    // As in VS Code: removed lines red, added lines green.
    return h_flex().w_full().h(19).flex_none().gap(10).opacity(dim ? 0.45 : 1)
      .when(kind === "+", e => e.bg(t.ansi2 + "33").text_color(t.ansi2)).when(kind === "-", e => e.bg(t.ansi1 + "33").text_color(t.ansi1))
      .child(div().w(36).flex_none().text_right().text_color(t.dim).child(number === undefined ? "" : String(number)))
      .child(div().w(10).flex_none().text_color(kind === "+" ? t.ansi2 : kind === "-" ? t.ansi1 : t.dim).child(kind === "+" || kind === "-" ? kind : ""))
      .child(div().flex_1().min_w(0).truncate().child(text));
  }

  discardButton(t, i, what, work) {
    const key = `${this.sel.path}#${i}`, armed = this.arming === key;
    return this.button(t, `discard-${i}`, armed ? `Confirmar: descartar ${what}` : "Descartar", cx => this.discard(cx, key, work),
      { danger: armed, tip: what === "arquivo" ? "Apaga este arquivo novo (não dá para desfazer)" : "Desfaz esta mudança no arquivo (não dá para desfazer)" });
  }

  hunk(t, h, i, staged) {
    const key = `${this.sel.path}#${i}`, skipped = !staged && this.skipped.has(key);
    const [head, ...body] = h.rows;
    const actions = staged
      ? [this.button(t, `undo-${i}`, "Desfazer", cx => this.act(cx, "Desfazer", s => this.apply(s, h.patch, true)), { tip: "Tirar este trecho dos aprovados" })]
      : h.patch === null
        ? [this.discardButton(t, i, "arquivo", s => this.git(s, ["clean", "-f", "-q", "--", this.sel.path])),
           this.button(t, `ok-${i}`, "Aprovar arquivo", cx => this.approveFile(cx, this.sel.path), { primary: true })]
        : [this.discardButton(t, i, "trecho", s => this.apply(s, h.patch, true, true)),
           this.button(t, `skip-${i}`, skipped ? "Mostrar" : "Pular", cx => { skipped ? this.skipped.delete(key) : this.skipped.add(key); cx.notify(); }, { tip: "Deixar este trecho fora do commit" }),
           this.button(t, `ok-${i}`, "Aprovar", cx => this.act(cx, "Aprovar", s => this.apply(s, h.patch, false)), { primary: true, tip: "Mandar este trecho para o commit (git add)" })];
    return v_flex().flex_none().rounded(8).border_1().border_color(t.border).overflow_hidden().mb(10)
      .child(h_flex().h(36).px(10).gap(8).items_center().bg(t.raised)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(skipped ? `${head.text}  · pulado` : head.text))
        .children(actions))
      .when(!skipped, el => el.child(v_flex().py(4).children(body.map(r => this.row(r, t, false))))) ;
  }

  // The branch picker's content: click a branch to switch to it.
  branchList(t) {
    const list = this.branches, current = this.status?.branch;
    return v_flex().id("branch-list").w(280).max_h(340).overflow_y_scroll().p(4).gap(1).rounded(8)
      .border_1().border_color(t.border).bg(t.popover).text_size(12.5)
      .when(list === null, el => el.child(div().px(10).py(6).text_color(t.dim).child("Lendo branches…")))
      .when(list?.length === 0, el => el.child(div().px(10).py(6).text_color(t.dim).child("Nenhuma branch")))
      .children((list ?? []).map(b => h_flex().id(`branch-${b.remote ? "r" : "l"}-${b.name}`).h(28).px(10).gap(8).items_center()
        .rounded(6).cursor_pointer().hover(st => st.bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); this.switchBranch(cx, b.name); })
        .child(div().w(12).flex_none().text_color(t.done).child(b.name === current ? "✓" : ""))
        .child(div().flex_1().min_w(0).truncate().child(b.name))
        .when(b.remote, el => el.child(div().text_size(11).text_color(t.dim).child("remota")))));
  }

  dialog(t) {
    const s = this.status;
    const mono = settings().font_family ?? "JetBrains Mono";
    if (!s) return v_flex().size_full().items_center().justify_center().text_color(t.dim).child(this.loading ? "Lendo o git…" : "Esta pasta não é um repositório git");
    const todo = s.files.filter(pending), done = s.files.filter(approved);
    const canCommit = Boolean(this.message.trim()) && done.length > 0 && !this.busy;
    let budget = MAX_ROWS;
    const shown = this.hunks.filter(h => (budget -= h.rows.length) >= 0 || h === this.hunks[0]);
    return v_flex().id("git").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().h(48).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Mudanças"))
        .child(Popover.new("branch-switch")
          .trigger(h_flex().id("branch-chip").h(26).px(6).gap(5).items_center().rounded(6).cursor_pointer()
            .text_color(t.muted).hover(st => st.bg(t.hover)).tooltip("Trocar de branch")
            .child(svg("mods/workspace-chrome/branch.svg").size(12)).child(s.branch ?? "detached"))
          .content(this.branchList(t))
          .open(Boolean(this.branchOpen))
          .on_open_change((open, cx) => { this.branchOpen = open; if (open) this.loadBranches(cx); cx.notify(); }))
        .children(this.syncText(s, t).map(x => div().text_size(12).text_color(x.color).child(x.text)))
        .child(div().flex_1())
        .when(Boolean(this.busy), el => el.child(div().text_size(12).text_color(t.dim).child(`${this.busy}…`)))
        .child(this.button(t, "fetch", "Atualizar", cx => this.fetch(cx), { tip: "git fetch" }))
        .child(this.button(t, "pull", s.behind ? `Pull ↓${s.behind}` : "Pull", cx => this.act(cx, "Pull", s => exec("env", [...NETWORK, "git", "pull", "--ff-only"], { cwd: s.root, on: s.on, timeout: 120000 })), { enabled: Boolean(s.upstream) && !this.busy, tip: "git pull --ff-only" }))
        .child(this.button(t, "push", s.ahead ? `Push ↑${s.ahead}` : "Push", cx => this.act(cx, "Push", s => this.push(s)), { enabled: !this.busy, tip: s.upstream ? "git push" : "git push -u origin HEAD" })))
      .child(h_flex().flex_1().min_h(0)
        .child(div().w(320).flex_none().h_full().relative().border_r(1).border_color(t.border)
          .child(v_flex().id("git-files").absolute().inset_0().overflow_y_scroll().p(6)
            .child(this.section(t, "Para aprovar", todo.length, todo.length > 1 && this.button(t, "all", "Aprovar tudo", cx => this.act(cx, "Aprovar tudo", s => this.git(s, ["add", "-A"])))))
            .children(todo.map(f => this.fileRow(t, f, false)))
            .when(!todo.length, el => el.child(div().px(8).py(4).text_size(12).text_color(t.dim).child("Nada para aprovar")))
            .child(this.section(t, "Aprovados", done.length))
            .children(done.map(f => this.fileRow(t, f, true)))
            .when(!done.length, el => el.child(div().px(8).py(4).text_size(12).text_color(t.dim).child("Aprove trechos ou arquivos para o commit"))))
          .child(Scrollbar.vertical("git-files").absolute().inset_0()))
        .child(div().flex_1().min_w(0).h_full().relative()
          .child(v_flex().id("git-diff").absolute().inset_0().overflow_y_scroll().p(12).font_family(mono).text_size(12)
            .when(Boolean(this.sel), el => el.child(h_flex().mb(10).gap(8).items_center().font_family(settings().ui_font ?? "Geist").text_size(13)
              .child(image(fileIcon(this.sel.path)).size(16).flex_none())
              .child(div().font_medium().child(this.sel.path))
              .child(div().text_size(11.5).text_color(t.dim).child(this.sel.staged ? "aprovado · Desfazer tira do commit" : "Aprovar manda o trecho para o commit"))))
            .children(shown.map((h, i) => this.hunk(t, h, i, Boolean(this.sel?.staged))))
            .when(shown.length < this.hunks.length, el => el.child(div().text_color(t.dim).child("Diff grande: mostrando só o começo. Use Aprovar arquivo na lista.")))
            .when(Boolean(this.sel) && !this.hunks.length && !this.loading, el => el.child(div().text_color(t.dim).child(this.binary ? "Arquivo binário: sem diff de texto. Use ✓ na lista." : "Sem diferenças de texto.")))
            .when(!this.sel, el => el.child(div().text_color(t.dim).child("Nenhuma mudança. Tudo limpo."))))
          .child(Scrollbar.vertical("git-diff").absolute().inset_0())))
      .when(Boolean(this.note), el => el.child(div().px(16).py(6).text_size(12).text_color(t.ansi1).child(this.note)))
      .child(h_flex().flex_none().p(12).gap(8).border_t(1).border_color(t.border)
        .child(div().id("commit-message").flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(8).border_1().border_color(t.border).cursor_text()
          .child(Input.new(this.input).h_full().text_size(12.5).text_color(t.foreground)))
        .child(this.button(t, "suggest", this.suggesting ? "Gerando…" : "\u2728 IA", cx => this.suggest(cx),
          { enabled: done.length > 0 && !this.suggesting, tip: "A IA escreve a mensagem a partir do que foi aprovado" }))
        .child(this.button(t, "commit", done.length ? `Commit (${done.length})` : "Commit", cx => this.commit(cx, false), { primary: true, enabled: canCommit, tip: "Commit só do que foi aprovado" }))
        .child(this.button(t, "commit-push", "Commit e Push", cx => this.commit(cx, true), { enabled: canCommit })));
  }

  render(cx) {
    if (!checking() && where() !== this.key) this.refresh(cx);
    const t = theme();
    return this.summaryMode ? this.summary(t) : this.dialog(t);
  }
}
