// A meta line of a hover card (branch, folder, machine): a glyph and its text; with `copy`, a click
// puts `value` (else the text) on the clipboard. Hovered, its row lights and a copy mark shows at
// the right: the mark takes the row's own text color, invisible until the row is hovered.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { alpha } from "../cards-model.js";

const MONO = "Nerdwand Mono";
const COPY = "\u{F018F}"; // nf-md-content_copy

/** { id, glyph, text, value?, extra?: elements after the text, copy?: (value, cx) => void } */
export function metaRow(t, { id, glyph, text, value, extra, copy }) {
  const row = h_flex().id(id).gap(6).items_center().min_w(0).mx(-5).px(5).h(20).rounded(5)
    .child(div().flex_none().w(12).font_family(MONO).text_size(11).text_color(t.dim).child(glyph))
    .child(div().flex_initial().min_w(0).truncate().text_size(11).text_color(alpha(t.foreground, 0.7)).child(text))
    .when(Boolean(extra?.length), (el) => el.children(extra));
  if (!copy) return row;
  return row.cursor_pointer().text_color(alpha(t.dim, 0))
    .hover((s) => s.bg(alpha(t.foreground, 0.06)).text_color(t.dim))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); copy(value ?? text, cx); })
    .child(div().flex_1())
    .child(div().flex_none().font_family(MONO).text_size(11).child(COPY));
}
