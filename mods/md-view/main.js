import { View, div } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, TextView } from "gpui-base";
import { checking, closeOverlay, exec, nextCommand, pickFiles, props, readTextFile, settings, theme, writeTextFile } from "herdr";
import { openMarkdown } from "./open.js";

const MODES = [["view", "Ver"], ["edit", "Editar"], ["split", "Dividir"]];

export default class MdView extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.file = p.file ?? null;
    this.machine = p.machine ?? null;
    this.mode = "view";
    this.text = null; // what the screen shows
    this.disk = null; // what the file held when last read or saved
    this.error = null;
    this.changed = false;
    if (checking()) return;
    if (!this.file) { this.pick(cx); return; }
    this.load(cx);
    cx.timer.every(2000, cx => this.poll(cx));
    cx.spawn(async cx => {
      for (;;) {
        const c = await nextCommand();
        if (c === "save") this.save(cx);
        else if (c === "toggle") { this.setMode(this.mode === "view" ? "split" : "view", cx); }
        cx.notify();
      }
    });
  }

  // Opened with no file (the command palette): ask for one, open it in a tab, close.
  pick(cx) {
    cx.spawn(async cx => {
      try {
        const files = await pickFiles({ prompt: "Abrir" });
        if (files?.[0]) openMarkdown(files[0]);
      } catch {}
      const id = props()?.overlay;
      if (id) closeOverlay(id);
    });
  }

  get readonly() { return this.machine !== null; } // writeTextFile only reaches this computer
  get dirty() { return this.text !== null && this.text !== this.disk; }

  async load(cx) {
    try {
      const text = await readTextFile(this.file, { on: this.machine });
      if (text === null) this.error = "Arquivo não encontrado";
      else { this.disk = text; this.text = text; this.error = null; this.changed = false; this.editor?.set_value(text); }
    } catch { this.error = "Não foi possível abrir (grande demais ou ilegível)"; }
    cx.notify();
  }

  async poll(cx) {
    if (this.text === null) return;
    try {
      const now = await readTextFile(this.file, { on: this.machine });
      if (now === null || now === this.disk) return;
      if (this.dirty) { this.changed = true; }
      else { this.disk = now; this.text = now; this.editor?.set_value(now); }
      cx.notify();
    } catch {}
  }

  async save(cx) {
    if (!this.dirty || this.readonly) return;
    try {
      await writeTextFile(this.file, this.text, this.disk);
      this.disk = this.text; this.error = null; this.changed = false;
    } catch { this.error = "O arquivo mudou no disco. Recarregue antes de salvar."; this.changed = true; }
    cx.notify();
  }

  setMode(mode, cx) {
    this.mode = mode;
    if (mode !== "view" && !this.editor && this.text !== null) this.makeEditor(cx);
    if (mode !== "view") this.editor?.focus(); else this.editor?.blur();
    cx.notify();
  }

  makeEditor(cx) {
    const t = theme();
    this.editor = EditorState.new({
      language: "markdown", value: this.text, readonly: this.readonly, soft_wrap: true, line_numbers: false,
      syntax: { heading: t.accent, strong: t.foreground, emphasis: t.foreground, code: t.ansi2, quote: t.dim, list: t.ansi3, link: t.ansi4 },
    });
    this.editor.on("change", (_e, cx) => { this.text = this.editor.value(); cx.notify(); });
  }

  link(url, cx) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return exec("open", [url]).catch(() => {});
    const base = this.file.split("/").slice(0, -1);
    const rel = url.split("#")[0];
    if (!rel) return;
    const parts = rel.startsWith("/") ? [] : base;
    for (const seg of rel.split("/")) { if (seg === "..") parts.pop(); else if (seg && seg !== ".") parts.push(seg); }
    const path = (rel.startsWith("/") ? "/" : "") + parts.join("/");
    if (/\.(md|markdown|mdx)$/i.test(path)) openMarkdown(path, { machine: this.machine });
    else exec("open", [path]).catch(() => {});
  }

  button(t, id, label, action, active = false, disabled = false) {
    return div().id(id).h(24).px(10).flex_none().rounded(6).flex().items_center().text_size(12)
      .when(active, el => el.bg(t.selected).text_color(t.foreground))
      .when(!active, el => el.text_color(disabled ? t.dim : t.muted).when(!disabled, e => e.hover(s => s.bg(t.hover).text_color(t.foreground))))
      .when(!disabled, el => el.cursor_pointer().on_click((_e, cx) => { action(cx); cx.notify(); }))
      .child(label);
  }

  preview(t) {
    return v_flex().id("md-preview").flex_1().min_w(0).min_h(0).overflow_y_scrollbar().items_center().py(20).px(28)
      .child(v_flex().w_full().max_w(820).text_color(t.foreground).text_size(14)
        .child(TextView.markdown("md-text", this.text).selectable(true).on_link_click((url, cx) => this.link(url, cx))));
  }

  render(cx) {
    const t = theme();
    if (!this.file) return div().size_full();
    const name = this.file.split("/").pop();
    const font = settings();
    const showEditor = this.mode !== "view" && this.editor && this.text !== null;
    return v_flex().id("md-view").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .child(h_flex().h(38).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().min_w(0).truncate().text_size(13).font_medium().child(name))
        .when(this.dirty, el => el.child(div().size(7).rounded_full().flex_none().bg(t.accent).tooltip("Alterações sem salvar")))
        .when(this.readonly, el => el.child(div().text_size(11).text_color(t.dim).child("somente leitura (outra máquina)")))
        .child(div().flex_1())
        .when(this.changed, el => el.child(this.button(t, "md-reload", "Mudou no disco · recarregar", cx2 => this.load(cx2))))
        .children(MODES.map(([m, label]) => this.button(t, `md-mode-${m}`, label, cx2 => this.setMode(m, cx2), this.mode === m)))
        .when(!this.readonly, el => el.child(this.button(t, "md-save", "Salvar", cx2 => this.save(cx2), false, !this.dirty))))
      .when(Boolean(this.error), el => el.child(div().px(14).py(8).text_size(12).text_color(t.blocked).child(this.error)))
      .when(this.text === null && !this.error, el => el.child(div().p(16).text_color(t.dim).child("Abrindo…")))
      .when(this.text !== null, el => el.child(h_flex().flex_1().min_h(0)
        .when(this.mode !== "edit", el2 => el2.child(this.preview(t)))
        .when(showEditor, el2 => el2.child(div().flex_1().min_w(0).min_h(0).p(8)
          .when(this.mode === "split", e => e.border_l(1).border_color(t.border))
          .child(Editor.new(this.editor).font_family(font.font_family).text_size(font.font_size).size_full())))));
  }
}
