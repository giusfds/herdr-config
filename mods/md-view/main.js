import { View, div } from "gpui-kit";
import { h_flex, v_flex, TextView, TextareaState, Textarea } from "gpui-base";
import { checking, closeOverlay, exec, nextCommand, pickFiles, props, readTextFile, theme, writeTextFile } from "herdr";
import { openMarkdown } from "./open.js";

// A Markdown file as the main screen, one flowing page. Everything is drawn formatted except
// the paragraph the cursor is in, which shows its Markdown (as Obsidian does for the current
// line). No boxes, no buttons: click anywhere to write, Enter starts the next paragraph (and
// continues lists and quotes), and the file saves itself when typing pauses.

const FENCE = /^\s*(```+|~~~+)/;
const LIST = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
const PROSE_FONT = "SF Pro Text";

function parse(text) {
  const blocks = [];
  let cur = [];
  let fence = null;
  const flush = () => { if (cur.length) { blocks.push(cur.join("\n")); cur = []; } };
  for (const line of text.split("\n")) {
    const m = line.match(FENCE);
    if (fence) {
      cur.push(line);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) { fence = null; flush(); }
      continue;
    }
    if (m) { flush(); fence = m[1]; cur.push(line); continue; }
    if (line.trim() === "") { flush(); continue; }
    cur.push(line);
  }
  flush();
  return blocks;
}

function openFence(text) {
  let fence = null;
  for (const line of text.split("\n")) {
    const m = line.match(FENCE);
    if (!m) continue;
    if (!fence) fence = m[1];
    else if (m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
  }
  return fence !== null;
}

function serialize(blocks) {
  const parts = blocks.map(b => b.src.replace(/\s+$/, "")).filter(s => s.trim() !== "");
  return parts.length ? parts.join("\n\n") + "\n" : "";
}

export default class MdView extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.file = p.file ?? null;
    this.machine = p.machine ?? null;
    this.text = null;
    this.disk = null;
    this.blocks = [];
    this.nextId = 1;
    this.editing = null;
    this.ta = null;
    this.busy = false; // set while this view rewrites the textarea itself
    this.edited = false;
    this.lastEdit = 0;
    this.linkAt = 0;
    this.saving = false;
    this.error = null;
    this.changed = false;
    if (checking()) return;
    if (!this.file) { this.pick(cx); return; }
    this.load(cx);
    cx.timer.every(800, cx => this.tick(cx));
    cx.spawn(async cx => {
      for (;;) {
        const c = await nextCommand();
        if (c === "save") this.save(cx);
        cx.notify();
      }
    });
  }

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

  get readonly() { return this.machine !== null; }
  get dirty() { return this.edited && this.text !== null && this.text !== this.disk; }

  setFromDisk(text) {
    this.closeEditor();
    this.disk = text;
    this.text = text;
    this.blocks = parse(text).map(src => ({ id: this.nextId++, src, v: 0 }));
    this.edited = false;
    this.changed = false;
  }

  async load(cx) {
    try {
      const text = await readTextFile(this.file, { on: this.machine });
      if (text === null) this.error = "Arquivo não encontrado";
      else { this.setFromDisk(text); this.error = null; }
    } catch { this.error = "Não foi possível abrir (grande demais ou ilegível)"; }
    cx.notify();
  }

  async tick(cx) {
    if (this.text === null) return;
    if (this.dirty && Date.now() - this.lastEdit > 900) await this.save(cx);
    try {
      const now = await readTextFile(this.file, { on: this.machine });
      if (now === null || now === this.disk) return;
      if (this.dirty || this.editing !== null) this.changed = true;
      else this.setFromDisk(now);
      cx.notify();
    } catch {}
  }

  async save(cx) {
    if (!this.dirty || this.readonly || this.saving) return;
    this.saving = true;
    const snap = this.text;
    try {
      await writeTextFile(this.file, snap, this.disk);
      this.disk = snap; this.error = null; this.changed = false;
    } catch { this.error = "O arquivo mudou no disco. Recarregue antes de continuar."; this.changed = true; }
    this.saving = false;
    cx.notify();
  }

  // ── editing ────────────────────────────────────────────────────────────────

  startEdit(id, cx) {
    if (this.readonly || this.editing === id) return;
    this.commit();
    this.openEditor(id);
    cx.notify();
  }

  openEditor(id) {
    const b = this.blocks.find(x => x.id === id);
    if (!b) return;
    const ta = TextareaState.new({ value: b.src, rows: 1 });
    ta.set_auto_grow(1, 60);
    ta.set_soft_wrap(true);
    ta.on("change", (_e, cx) => this.onChange(ta, cx));
    ta.on("blur", (_e, cx) => { if (this.ta === ta) { this.commit(); cx.notify(); } });
    this.ta = ta;
    this.editing = id;
    ta.focus();
    ta.set_selected_range({ start: b.src.length, end: b.src.length });
  }

  closeEditor() {
    const old = this.ta;
    this.ta = null;
    this.editing = null;
    if (old) { try { old.release(); } catch {} }
  }

  // Splits `b` at the paragraph break and moves the cursor to a fresh block after it.
  splitAfter(b, head, tail) {
    b.src = head;
    b.v++;
    const nb = { id: this.nextId++, src: tail, v: 0 };
    this.blocks.splice(this.blocks.indexOf(b) + 1, 0, nb);
    this.closeEditor();
    this.openEditor(nb.id);
  }

  onChange(ta, cx) {
    if (this.ta !== ta || this.busy) return;
    const b = this.blocks.find(x => x.id === this.editing);
    if (!b) return;
    let val = ta.value();
    if (val !== b.src) { this.edited = true; this.lastEdit = Date.now(); }
    b.src = val;

    if (!openFence(val)) {
      const parts = parse(val);
      if (parts.length > 1) {
        // Pasted several paragraphs: the rest become their own blocks.
        const news = parts.slice(1).map(src => ({ id: this.nextId++, src, v: 0 }));
        b.src = parts[0]; b.v++;
        this.blocks.splice(this.blocks.indexOf(b) + 1, 0, ...news);
        this.closeEditor();
        this.openEditor(news[news.length - 1].id);
      } else if (val.endsWith("\n") && ta.selected_range().start === val.length) {
        // Enter at the end of the paragraph.
        const body = val.replace(/\n+$/, "");
        const lines = body.split("\n");
        const last = lines[lines.length - 1];
        const li = last.match(LIST);
        const quote = last.match(/^(\s*>+\s?)(.*)$/);
        if (/\n\n$/.test(val) || body === "") {
          this.splitAfter(b, body, "");
        } else if (li && li[3].trim() === "") {            // Enter on an empty bullet leaves the list
          this.splitAfter(b, lines.slice(0, -1).join("\n"), "");
        } else if (li) {                                    // continue the list
          const n = /^\d+\./.test(li[2]) ? `${parseInt(li[2], 10) + 1}.` : li[2];
          this.busy = true;
          const next = `${body}\n${li[1]}${n} `;
          ta.set_value(next); ta.set_selected_range({ start: next.length, end: next.length });
          this.busy = false; b.src = next;
        } else if (quote && quote[2].trim() === "") {
          this.splitAfter(b, lines.slice(0, -1).join("\n"), "");
        } else if (quote) {
          this.busy = true;
          const next = `${body}\n${quote[1]}`;
          ta.set_value(next); ta.set_selected_range({ start: next.length, end: next.length });
          this.busy = false; b.src = next;
        } else if (/^#{1,6}\s/.test(body) || lines.length === 1) {
          this.splitAfter(b, body, "");                     // a heading or one-line paragraph ends here
        } else {
          this.splitAfter(b, body, "");
        }
      }
    }
    this.text = serialize(this.blocks);
    cx.notify();
  }

  commit() {
    if (this.editing === null) return;
    const b = this.blocks.find(x => x.id === this.editing);
    const val = (this.ta?.value() ?? b?.src ?? "").replace(/\s+$/, "");
    if (b) {
      if (!val.trim()) this.blocks = this.blocks.filter(x => x !== b);
      else b.src = val;
      b.v++;
    }
    if (this.edited) this.text = serialize(this.blocks);
    this.closeEditor();
  }

  appendBlock(cx) {
    if (this.readonly) return;
    const last = this.blocks[this.blocks.length - 1];
    if (last && this.editing === last.id) return;
    this.commit();
    const b = { id: this.nextId++, src: "", v: 0 };
    this.blocks.push(b);
    this.openEditor(b.id);
    cx.notify();
  }

  link(url) {
    this.linkAt = Date.now();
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

  // ── drawing ────────────────────────────────────────────────────────────────

  renderBlock(t, b) {
    if (b.id === this.editing && this.ta) {
      return div().id(`md-edit-${b.id}`).w_full().py(5)
        .child(Textarea.new(this.ta).w_full().font_family(PROSE_FONT).text_size(15));
    }
    return div().id(`md-block-${b.id}`).w_full().py(5)
      .when(!this.readonly, el => el.cursor_text())
      .on_click((_e, cx) => { if (Date.now() - this.linkAt > 500) this.startEdit(b.id, cx); })
      .child(TextView.markdown(`md-text-${b.id}-${b.v}`, b.src).on_link_click(url => this.link(url)));
  }

  render(cx) {
    const t = theme();
    if (!this.file) return div().size_full();
    const name = this.file.split("/").pop();
    return v_flex().id("md-view").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .on_key_down((e, cx2) => {
        if (e.keystroke === "escape" && this.editing !== null) { this.commit(); cx2.notify(); cx2.stop_propagation(); }
        else if (e.keystroke === "cmd-s") { this.save(cx2); cx2.stop_propagation(); }
      })
      .child(h_flex().h(34).flex_none().px(20).gap(8).items_center()
        .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(name))
        .when(this.dirty, el => el.child(div().size(6).rounded_full().flex_none().bg(t.accent)))
        .when(this.readonly, el => el.child(div().text_size(11).text_color(t.dim).child("somente leitura")))
        .child(div().flex_1())
        .when(this.changed, el => el.child(div().id("md-reload").text_size(12).text_color(t.accent).cursor_pointer()
          .on_click((_e, cx2) => this.load(cx2)).child("Mudou no disco · recarregar"))))
      .when(Boolean(this.error), el => el.child(div().px(20).py(6).text_size(12).text_color(t.blocked).child(this.error)))
      .when(this.text === null && !this.error, el => el.child(div().p(20).text_color(t.dim).child("Abrindo…")))
      .when(this.text !== null, el => el.child(
        v_flex().id("md-scroll").flex_1().min_h(0).overflow_y_scrollbar().items_center().px(32).pb(40)
          .child(v_flex().w_full().max_w(760).text_size(15)
            .children(this.blocks.map(b => this.renderBlock(t, b)))
            .child(div().id("md-tail").w_full().min_h(200).flex_1().cursor_text()
              .on_click((_e, cx2) => this.appendBlock(cx2))
              .when(this.blocks.length === 0 && !this.readonly, el2 => el2.child(div().py(4).text_color(t.dim).child("Clique para começar a escrever…")))))));
  }
}
