// The hover card of a folded "+N more" row (cards style): the minimized spaces it hides, drawn as
// the sidebar draws them (render/cards.js hiddenCards) on the sidebar's own background, under a
// label like the sidebar's. Same open state and unroll as the agent card.

import { div } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { alpha } from "../cards-model.js";

const WIDTH = 340;
const UNROLL = { duration: 240, easing: "ease-out" };
const FADE = { duration: 140, easing: "ease-out" };
const GAP = 10; // as the sidebar's CARD_GAP

function body(t, more, o) {
  return v_flex().id(`${o.id}-body`).w(WIDTH).pt(6).pb(10).px(8).gap(4).rounded(10)
    .bg(t.chrome).border_1().border_color(alpha(t.foreground, 0.1)).shadow_lg()
    .child(h_flex().h(22).px(4).items_center().justify_between().text_size(11).text_color(t.dim)
      .child("Minimized")
      .child(div().text_size(10.5).child(`${more.count} space${more.count === 1 ? "" : "s"}`)))
    .child(v_flex().gap(GAP).min_w(0).children(o.draw()));
}

/**
 * `row` with its hover card beside it. `o`: { id, open, armed, hover(part, hovered, cx), draw() }:
 * draw gives the cards, asked for only while the card is open.
 */
export function moreCard(t, more, row, o) {
  const trigger = row.on_hover((hovered, cx) => o.hover("row", hovered, cx));
  if (!o.open) return Popup.new(o.id, trigger).anchor("left_center");
  const card = div().id(`${o.id}-clip`).flex_none().overflow_hidden().rounded(10)
    .w(o.armed ? WIDTH : 0).opacity(o.armed ? 1 : 0)
    .transition("width", UNROLL).transition("opacity", FADE)
    .on_hover((hovered, cx) => o.hover("card", hovered, cx))
    .child(body(t, more, o).flex_none());
  return Popup.new(o.id, trigger).anchor("left_center").content(card);
}
