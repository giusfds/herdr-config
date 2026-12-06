// A Claude subagent's conversation, live. Opened as a dialog with props { session, agent, title }.
// Esc closes.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { props, closeOverlay, theme, exec, appHome, checking } from "herdr";

export default class SubagentView extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.scroll = ScrollHandle.new();
    this.data = null;
    if (checking()) return;
    const load = cx => cx.spawn(async cx => {
      const p = props() ?? {};
      try {
        const r = await exec("python3", [`${appHome()}/mods/subagent-view/read.py`, p.session ?? "", p.agent ?? ""], { timeout: 10000 });
        if (r.code !== 0) return;
        const next = JSON.parse(r.stdout);
        const grew = (next.total ?? 0) !== (this.data?.total ?? 0);
        this.data = next;
        if (grew) this.scroll.scroll_to_bottom();
        cx.notify();
      } catch {}
    });
    load(cx);
    cx.timer.every(2000, load);
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const style = {
      prompt: { label: "tarefa", color: t.accent },
      text: { label: "agente", color: t.foreground },
      tool: { label: "ferramenta", color: t.ansi3 ?? t.muted },
      result: { label: "resultado", color: t.dim },
    };
    const events = this.data?.events ?? [];
    const body = this.data?.missing
      ? [div().text_color(t.dim).child("Ainda sem conversa gravada para este subagente.")]
      : !this.data ? [div().text_color(t.dim).child("Carregando…")]
      : events.map((e, i) => {
        const s = style[e.kind] ?? style.text;
        return v_flex().id(`ev-${i}`).gap(2).flex_none()
          .child(div().text_size(10.5).text_color(t.dim).child(s.label))
          .child(div().text_size(e.kind === "text" || e.kind === "prompt" ? 13 : 12).text_color(s.color)
            .when(e.kind === "tool" || e.kind === "result", el => el.font_family("FiraCode Nerd Font"))
            .child(e.text));
      });
    return v_flex().id("subagent-view").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        closeOverlay(p.overlay);
        cx.stop_propagation();
      })
      .size_full().min_h(0).p(16).gap(12).rounded(10).bg(t.popover).text_size(13)
      .child(h_flex().items_center().gap(8)
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child(p.title ?? "Subagente"))
        .child(div().text_size(11).text_color(t.dim).child(this.data?.total ? `${this.data.total} passos` : ""))
        .child(div().flex_1())
        .child(div().id("close").px(6).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover)).on_click(() => closeOverlay(p.overlay)).child("Esc")))
      .child(v_flex().id("events").flex_1().min_h(0).gap(12).overflow_y_scroll().track_scroll(this.scroll).children(body));
  }
}
