// The keybind list as an 80% dialog: sidebar, tab and pane navigation side by side, the rest below.
// Reads keys.json through keys(); edit keys.json to change any of them. Opened by mod.open:keybinds.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { keys, props, closeOverlay, theme } from "herdr";
import { SECTIONS, group, label, chords } from "./model.js";

const GENERAL_COLUMNS = 3;

/** Splits a list into n columns, top to bottom then left to right. */
function columns(list, n) {
  const per = Math.ceil(list.length / n) || 1;
  return Array.from({ length: n }, (_, i) => list.slice(i * per, (i + 1) * per));
}

export default class Keybinds extends View {
  init(_props, cx) {
    this.filter = "";
    this.input = InputState.new({ placeholder: "Type to filter…" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); cx.notify(); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
  }

  chip(text) {
    const t = theme();
    return div().px(6).h(20).flex().items_center().rounded(5).border_1().border_color(t.border).bg(t.background)
      .text_size(11.5).font_medium().text_color(t.accent).whitespace_nowrap().child(text);
  }

  row(b, i) {
    const t = theme();
    const where = b.section !== "global" ? b.section : "";
    return h_flex().id(`k${i}`).h(28).px(8).gap(10).items_center().rounded(6).hover((s) => s.bg(t.hover))
      .child(h_flex().min_w(140).flex_shrink_0().gap(3).items_center().children(b.alts.flatMap((keys, n) => [
        ...(n > 0 ? [div().px(2).text_size(11).text_color(t.dim).child("or")] : []),
        ...chords(keys).map((c) => this.chip(c)),
      ])))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(label(b.action)))
      .when(!!where, (el) => el.child(div().flex_shrink_0().text_size(10.5).text_color(t.dim).child(where)));
  }

  list(id, rows) {
    const t = theme();
    return v_flex().flex_1().min_w(0).gap(1)
      .when(rows.length === 0, (el) => el.child(div().px(8).py(4).text_color(t.dim).child("Nothing matches")))
      .children(rows.map((b, i) => this.row(b, `${id}-${i}`)));
  }

  card(id, title, body) {
    const t = theme();
    return v_flex().flex_1().min_w(0).gap(8).p(12).rounded(10).border_1().border_color(t.border)
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child(title))
      .child(body);
  }

  render(cx) {
    const t = theme();
    const g = group(keys(), this.filter);
    const close = () => closeOverlay(props().overlay);
    return v_flex()
      .id("keybinds")
      .track_focus(this.handle)
      .on_key_down((e) => { if (e.key === "escape") close(); })
      .size_full().min_h(0).p(18).gap(14).bg(t.popover).text_size(12.5)
      .child(
        h_flex().h(36).flex_none().gap(14).items_center()
          .child(div().text_size(16).font_semibold().text_color(t.foreground).child("Keybinds"))
          .child(Input.new(this.input).flex_1().h(34).px(10).rounded(8).border_1().border_color(t.accent).bg(t.background).text_size(12.8).text_color(t.foreground))
          .child(div().id("keybinds-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(close).child("Esc")),
      )
      // Everything under the filter scrolls as one page; the sections take their full height.
      .child(
        v_flex().id("keybinds-page").flex_1().min_h(0).overflow_y_scrollbar().gap(14)
          .child(
            h_flex().flex_none().gap(12).items_stretch()
              .children(SECTIONS.map((s) => this.card(`card-${s.id}`, s.title, this.list(s.id, g[s.id])))),
          )
          .child(
            h_flex().flex_none()
              .child(this.card("card-general", "General Binds",
                h_flex().gap(12).items_start()
                  .children(columns(g.general, GENERAL_COLUMNS).map((rows, i) => this.list(`general-${i}`, rows))))),
          ),
      );
  }
}
