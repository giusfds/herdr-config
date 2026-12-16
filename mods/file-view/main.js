import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { checking, props, readTextFile, theme, settings, exec, appHome } from "herdr";

// A file as the main screen: an image shown as a picture (SVG too), JSON pretty-printed.
// props: { file, machine, kind: "image" | "json" }. Read-only; code opens in nvim instead (see my-files).

const MAX = 2_000_000;

// Parsed and re-indented; a file that is not valid JSON is shown as it is, with the reason.
function pretty(text) {
  try { return { text: JSON.stringify(JSON.parse(text), null, 2), note: null }; }
  catch (e) { return { text, note: `Not valid JSON: ${e.message}. Showing the raw file.` }; }
}

export default class FileView extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.file = p.file ?? "";
    this.machine = p.machine ?? null;
    this.kind = p.kind ?? "json";
    this.code = null; this.note = null; this.error = null;
    if (checking()) return;
    // image() only reads paths under this app's folder: link the file in, under a name made from its path.
    if (this.kind === "image") {
      const ext = this.file.split(".").pop().toLowerCase();
      let h = 5381; for (const c of this.file) h = (Math.imul(h, 33) + c.charCodeAt(0)) >>> 0;
      const rel = `data/preview/${h.toString(16)}.${ext}`;
      cx.spawn(async cx => {
        await exec("sh", ["-c", 'mkdir -p "$1/data/preview" && ln -sf "$2" "$1/$3"', "sh", appHome(), this.file, rel]);
        this.link = rel; cx.notify();
      });
      return;
    }
    if (this.kind !== "json") return;
    cx.spawn(async cx => {
      try {
        const raw = await readTextFile(this.file, { on: this.machine });
        if (raw === null) this.error = "This file is no longer available";
        else if (raw.length > MAX) this.error = "File too large to format here";
        else {
          const { text, note } = pretty(raw);
          this.note = note;
          const t = theme();
          this.code = EditorState.new({ language: "json", readonly: true, value: text, font_family: settings().font_family,
            syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
        }
      } catch (e) { this.error = `Cannot read this file: ${e}`; }
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const body = this.kind === "image"
      ? div().flex_1().min_h(0).p(16).child(this.link ? image(this.link).size_full() : div())
      : this.error ? div().p(16).text_color(t.blocked).child(this.error)
      : this.code ? div().flex_1().min_h(0).child(Editor.new(this.code).size_full())
      : div().p(16).text_color(t.dim).child("Reading…");
    return v_flex().size_full().bg(t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().h(34).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().font_medium().truncate().child(this.file.split("/").pop()))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(this.note ?? this.file)))
      .child(body);
  }
}
