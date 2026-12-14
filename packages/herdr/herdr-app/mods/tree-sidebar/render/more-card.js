// The hover card of a folded "+N more" row (cards style): a second sidebar of the minimized spaces it hides, drawn as
// the sidebar draws them (render/cards.js hiddenCards) on the sidebar's own background, under a
// label like the sidebar's. Same open state and unroll as the agent card.

import { div } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { layout } from "herdr";

// The sidebar's own width, as the layout has it now.
const sidebarWidth = () => {
  const find = (n) => (n?.id === "sidebar" ? n : (n?.children ?? []).map(find).find(Boolean) ?? null);
  return find(layout())?.size?.px ?? 268;
};
const UNROLL = { duration: 240, easing: "ease-out" };
const FADE = { duration: 140, easing: "ease-out" };
const GAP = 10; // as the sidebar's CARD_GAP

// A second sidebar: its background, its header row ("Spaces" there, "Minimized" here), its list's
// padding and the gap between cards; only the edge and shadow say it floats.
function body(t, more, o, width) {
  return v_flex().id(`${o.id}-body`).w(width).rounded(8).overflow_hidden().text_size(13)
    .bg(t.chrome).border_1().border_color(t.border).shadow_lg()
    .child(h_flex().h(22).flex_none().pl(16).pr(10).items_center().justify_between().text_size(11).text_color(t.dim)
      .child("Minimized")
      .child(div().child(String(more.count))))
    .child(v_flex().pl(8).pr(16).pb(14).gap(GAP).min_w(0).children(o.draw()));
}

/**
 * `row` with its hover card beside it. `o`: { id, open, armed, hover(part, hovered, cx), draw() }:
 * draw gives the cards, asked for only while the card is open.
 */
export function moreCard(t, more, row, o) {
  const trigger = row.on_hover((hovered, cx) => o.hover("row", hovered, cx));
  if (!o.open) return Popup.new(o.id, trigger).anchor("left_center");
  const width = sidebarWidth();
  const card = div().id(`${o.id}-clip`).flex_none().overflow_hidden().rounded(8)
    .w(o.armed ? width : 0).opacity(o.armed ? 1 : 0)
    .transition("width", UNROLL).transition("opacity", FADE)
    .on_hover((hovered, cx) => o.hover("card", hovered, cx))
    .child(body(t, more, o, width).flex_none());
  return Popup.new(o.id, trigger).anchor("left_center").content(card);
}
