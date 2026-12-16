// Group headers (groups.js withGroupHeaders) and the "+N more groups" row (cards-model.js
// foldMinimizedGroups), drawn like the machine header in main.js grouped(): name, `+`, chevron;
// collapsed, the status counts of what it hides. gpui-kit only; the caller hands over the actions.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { statusDots } from "./cards.js";
import { alpha } from "../cards-model.js";
import { moreCard } from "./more-card.js";

const MONO = "Menlo";
// The header a dragged space or agent would drop on.
const litBg = (t) => alpha(t.accent || t.foreground, 0.28);

/**
 * The header row of one group. node: the `group:` node; o = { number (jump number or null), toggle(cx),
 * add(cx) | null, name color, drag: lit (a dragged space or agent would drop here), move(e, cx),
 * leave(cx), up(e, cx), menu(cx) (the right-click) }. A peeked group draws open (its spaces are shown) with a "peek" tag.
 */
export function groupHeader(t, cfg, node, o) {
  const g = node.group;
  const open = !g.collapsed || g.peeked;
  return h_flex().id(`group-${node.id}`).h(26).flex_none().px(8).gap(7).items_center().min_w(0).text_size(11).text_color(t.dim)
    .cursor_pointer().rounded(6).hover((s) => s.bg(o.lit ? litBg(t) : t.hover))
    .when(Boolean(o.lit), (el) => el.bg(litBg(t)))
    .on_click((_e, cx) => o.toggle(cx))
    .when(Boolean(o.move), (el) => el.on_mouse_move((e, cx) => o.move(e, cx)).on_hover((h, cx) => { if (!h) o.leave(cx); }))
    .when(Boolean(o.up), (el) => el.on_mouse_up("left", (e, cx) => o.up(e, cx)))
    .when(Boolean(o.menu), (el) => el.on_mouse_down("right", (_e, cx) => o.menu(cx)))
    .when(o.number != null, (el) => el.child(div().flex_none().w(10).font_family(MONO).text_color(t.muted).child(o.number)))
    .child(div().flex_1().min_w(0).truncate().font_weight(400).italic().text_color(o.color || t.foreground).child(g.name))
    .when(g.peeked, (el) => el.child(div().flex_none().text_color(t.dim).child("peek")))
    .when(!open && g.counts.length > 0, (el) => el.child(statusDots(t, cfg, g.counts)))
    .when(Boolean(o.add), (el) => el.child(div().id(`group-add-${node.id}`).flex_none().px(4).rounded(4)
      .tooltip(g.ungrouped ? "New space" : `New space in ${g.name}`)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); o.add(cx); }).child("+")))
    .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none());
}

/**
 * The "+N more groups" row ending a machine's section, with the hover card listing the hidden groups,
 * each with Restore. o = { hover: { shown, armed, over(key, part, hovered, cx) }, restore(id, cx), closeCard() }.
 */
export function groupsMoreRow(t, cfg, node, o) {
  const { key, count, groups } = node.moreGroups;
  const row = h_flex().id(`group-more-${key}`).h(22).px(8).gap(6).items_center().min_w(0).rounded(6)
    .text_size(cfg.text_sizes.fold).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(alpha(t.foreground, 0.05)).text_color(t.foreground))
    .child(div().flex_none().text_color(alpha(cfg.colors.space_title || t.foreground, 0.6)).child(`+${count} more groups`))
    .child(div().flex_1());
  const hk = `more:${key}`;
  return moreCard(t, { count }, row, {
    id: `group-more-card-${key}`, open: o.hover.shown === hk, armed: o.hover.armed,
    hover: (part, hovered, cx) => o.hover.over(hk, part, hovered, cx),
    draw: () => groups.map((g) => h_flex().id(`group-hidden-${g.id}`).h(26).px(8).gap(7).items_center().min_w(0).text_size(12).text_color(t.foreground)
      .child(div().flex_1().min_w(0).truncate().child(g.name))
      .when(g.counts.length > 0, (el) => el.child(statusDots(t, cfg, g.counts)))
      .child(div().id(`group-restore-${g.id}`).flex_none().px(6).h(18).flex().items_center().rounded(4).text_size(11).text_color(t.dim)
        .cursor_pointer().hover((s) => s.bg(alpha(t.foreground, 0.08)).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); o.closeCard(); o.restore(g.id, cx); }).child("Restore"))),
  });
}
