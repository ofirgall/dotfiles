// The hover card of a folded "+N more" row (cards style): the minimized spaces it hides, each with
// its branch and its agents (status and name), worktrees indented under their space. Click a
// space to open it; its + restores it into the list. Same open state and unroll as the agent card.

import { div } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { alpha, agentText, statusSummary } from "../cards-model.js";

const WIDTH = 320;
const PAD = 12;
const INDENT = 14;
const MAX_AGENTS = 3; // agents listed under one space; the rest are counted
const UNROLL = { duration: 240, easing: "ease-out" };
const FADE = { duration: 140, easing: "ease-out" };
const MONO = "Nerdwand Mono";
const BRANCH = "\u{E725}"; // nf-dev-git_branch

const stop = (_e, cx) => cx.stop_propagation();

function agentLine(t, a, o) {
  const { name } = agentText(a);
  return h_flex().h(18).gap(6).items_center().min_w(0)
    .child(o.statusMark(a.status, 9, `more-${a.address}`))
    .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(alpha(t.foreground, 0.72)).child(name));
}

function summary(t, agents, o) {
  return h_flex().flex_none().gap(5).items_center().children(statusSummary(agents).map(({ status, count }) =>
    h_flex().gap(2).items_center().child(o.statusMark(status, 9, null))
      .when(count > 1, (el) => el.child(div().text_size(10).font_family(MONO).text_color(t.dim).child(String(count))))));
}

function spaceItem(t, s, o) {
  const shown = s.agents.slice(0, MAX_AGENTS);
  const rest = s.agents.length - shown.length;
  const restore = div().id(`${o.id}-restore-${s.id}`).flex_none().size(18).flex().items_center().justify_center().rounded(5)
    .text_size(13).font_family(MONO).text_color(t.dim).cursor_pointer()
    .hover((st) => st.bg(alpha(t.foreground, 0.1)).text_color(t.foreground))
    .tooltip("Restore into the list")
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((_e, cx) => { cx.stop_propagation(); o.restore(s.id, cx); })
    .child("+");
  return v_flex().id(`${o.id}-space-${s.id}`).ml(s.depth * INDENT).px(8).py(6).gap(3).rounded(7).min_w(0).cursor_pointer()
    .when(s.depth > 0, (el) => el.border_l_1().border_color(alpha(o.titleColor, 0.25)).rounded_l(0))
    .hover((st) => st.bg(alpha(t.foreground, 0.06)))
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((_e, cx) => { cx.stop_propagation(); o.select(s.id, cx); })
    .child(h_flex().h(20).gap(7).items_center().min_w(0)
      .child(div().flex_initial().min_w(0).truncate().text_size(13).font_weight(s.depth ? 500 : 650).text_color(alpha(o.titleColor, s.depth ? 0.85 : 1)).child(s.name))
      .child(div().flex_1())
      .when(s.agents.length > 0, (el) => el.child(summary(t, s.agents, o)))
      .child(restore))
    .when(Boolean(s.branch), (el) => el.child(h_flex().gap(5).items_center().min_w(0).text_size(10.5).font_family(MONO).text_color(alpha(t.foreground, 0.4))
      .child(div().flex_none().child(BRANCH)).child(div().flex_1().min_w(0).truncate().child(s.branch))))
    .when(shown.length > 0, (el) => el.child(v_flex().pt(2).gap(1).children(shown.map((a) => agentLine(t, a, o)))))
    .when(rest > 0, (el) => el.child(div().pl(15).text_size(10.5).text_color(t.dim).child(`+${rest} more agent${rest === 1 ? "" : "s"}`)));
}

function body(t, more, o) {
  const n = more.count;
  return v_flex().id(`${o.id}-body`).w(WIDTH).gap(6).p(PAD).rounded(10)
    .bg(t.raised ?? t.chrome).border_1().border_color(alpha(t.foreground, 0.1)).shadow_lg()
    .child(h_flex().px(8).gap(6).items_center()
      .child(div().text_size(9.5).font_weight(600).text_color(alpha(t.dim, 0.9)).child("MINIMIZED"))
      .child(div().flex_1().h(1).bg(alpha(t.foreground, 0.08)))
      .child(div().text_size(10).font_family(MONO).text_color(t.dim).child(`${n} space${n === 1 ? "" : "s"}`)))
    .child(v_flex().gap(2).children(more.spaces.map((s) => spaceItem(t, s, o))))
    .child(div().px(8).pt(2).text_size(10).text_color(alpha(t.dim, 0.8)).child("Click to open · + to restore"));
}

/**
 * `row` with its hover card beside it. `o`: { id, open, armed, hover(part, hovered, cx),
 * select(id, cx), restore(id, cx), statusMark(status, size, key), titleColor }.
 */
export function moreCard(t, cfg, more, row, o) {
  const trigger = row.on_hover((hovered, cx) => o.hover("row", hovered, cx));
  if (!o.open) return Popup.new(o.id, trigger).anchor("left_center");
  const card = div().id(`${o.id}-clip`).flex_none().overflow_hidden().rounded(10)
    .w(o.armed ? WIDTH : 0).opacity(o.armed ? 1 : 0)
    .transition("width", UNROLL).transition("opacity", FADE)
    .on_hover((hovered, cx) => o.hover("card", hovered, cx))
    .child(body(t, more, o).flex_none());
  return Popup.new(o.id, trigger).anchor("left_center").content(card);
}
