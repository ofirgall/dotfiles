// The tab preview: hovering a tab shows a small skeleton of its whole layout. Every split
// gets a border in its own color (the one Alt+Shift+z would zoom drawn thicker), the
// focused pane the focus border, and panes a zoom hides are dimmed. Built only for the
// hovered tab, from tabLayout(tab) and panes(): no terminal contents are read.
import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run } from "herdr";
import { ZOOM_COLOR } from "./status.js";

// A web pane (no program of its own): a globe.
const WEB_ICON = "mods/tab-status/icons/globe.svg";

// The theme's ANSI colors, bright first: a split's color is picked by its id, so it stays put.
const SPLIT_COLORS = ["ansi12", "ansi13", "ansi11", "ansi10", "ansi14", "ansi9", "ansi4", "ansi5", "ansi3", "ansi2", "ansi6", "ansi1"];

export function splitColor(id, t) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return t[SPLIT_COLORS[h % SPLIT_COLORS.length]] ?? t.accent;
}

/** The pane ids under `node`. */
export function paneIds(node, out = new Set()) {
  if (!node) return out;
  if (node.kind === "pane") out.add(node.id);
  for (const c of node.children ?? []) paneIds(c, out);
  return out;
}

/** Finds a node by id. */
export function findNode(node, id) {
  if (!node || !id) return null;
  if (node.id === id) return node;
  for (const c of node.children ?? []) {
    const hit = findNode(c, id);
    if (hit) return hit;
  }
  return null;
}

/** What each pane looks like: shown (inside the zoom, or no zoom) and focused. */
export function paneStates(tl) {
  const zoomed = findNode(tl?.root, tl?.zoomed);
  const shown = zoomed ? paneIds(zoomed) : null;
  return { shown: (id) => !shown || shown.has(id), focused: (id) => id === tl?.focused };
}

/** The preview card's contents for a tab, `width` px wide. */
export function tabPreview({ tab, tl, panes, t, sp, width, height }) {
  const states = paneStates(tl);
  const byId = new Map(panes.map((p) => [p.pane, p]));
  const minimized = panes.filter((p) => p.minimized);
  const dot = (status) => status && t[status] ? div().flex_none().size(6).rounded(3).bg(t[status]) : null;

  const pane = (n) => {
    const p = byId.get(n.id);
    const focused = states.focused(n.id), shown = states.shown(n.id);
    const tint = focused ? t.foreground : t.muted;
    const icon = p?.program?.icon
      ? (p.program.tint ? svg(p.program.icon).size(20).text_color(tint) : image(p.program.icon).size(20))
      : p?.mod === "@web" ? svg(WEB_ICON).size(20).text_color(tint) : null;
    // What runs there (Neovim, zsh, Claude Code), unless someone named the pane.
    const known = p?.program && p.program.key !== "program" ? p.program.name : null;
    const title = p?.name || known || (p?.mod === "@web" ? "web" : p?.mod) || p?.title || "";
    // The icon in the middle, its name under it: readable at a glance however small the pane.
    return div().flex().flex_col().items_center().justify_center().id(`pv-${n.id}`).flex_grow(n.weight).flex_basis(0).min_w(0).min_h(0).p(4).gap(4)
      .rounded(4).bg(t.background).border(focused ? 2 : 1).border_color(focused ? t.accent : t.border)
      .when(!shown, (el) => el.opacity(0.35))
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => run("pane.focus", { pane: n.id }))
      // The status dot sits by the icon, leaving the name the pane's whole width.
      .when(Boolean(icon || dot(p?.status)), (el) => el.child(h_flex().gap(4).items_center()
        .when(Boolean(icon), (r) => r.child(icon))
        .when(Boolean(dot(p?.status)), (r) => r.child(dot(p.status)))))
      .child(div().max_w_full().min_w(0).truncate().text_size(10).text_color(focused ? t.foreground : t.muted).child(title));
  };

  const node = (n, root) => {
    if (n.kind === "pane") return pane(n);
    // A stack shows the child it's on.
    const kids = n.kind === "stack" ? (n.children ?? []).filter((c) => c.id === (n.active ?? n.children[0]?.id)) : n.children ?? [];
    const target = n.id === tl.target;
    // Plain flex (not h_flex/v_flex, which center): children fill the cross axis.
    const box = div().flex().when(n.kind === "column", (el) => el.flex_col()).flex_grow(n.weight).flex_basis(0).min_w(0).min_h(0).gap(3)
      .children(kids.map((c) => node(c, false)));
    // The tab's own split is the frame: no border of its own.
    if (root) return box.size_full();
    return box.p(3).rounded(5).border(target ? 2.5 : 1.5).border_color(splitColor(n.id, t));
  };

  const zoomedNode = findNode(tl?.root, tl?.zoomed);
  const zoomText = !tl?.zoomed ? null : zoomedNode?.kind === "pane" ? (tl.outer ? "pane zoomed in its group" : "pane zoomed") : "group zoomed";
  return v_flex().w(width).p(8).gap(6).rounded(8).bg(t.chrome).border(1).border_color(t.border)
    .child(h_flex().gap(6).items_center().text_size(11.5)
      .child(div().min_w(0).truncate().text_color(t.foreground).font_weight(600).child(tab.name))
      .child(div().flex_none().text_color(t.dim).child(`${panes.length} pane${panes.length === 1 ? "" : "s"}`))
      .when(Boolean(zoomText), (el) => el.child(div().flex_none().text_color(ZOOM_COLOR).child(`· ${zoomText}`))))
    .child(tl?.root
      ? div().flex().w_full().h(height).child(node(tl.root, true))
      : div().h(height).flex().items_center().justify_center().text_color(t.dim).child("empty"))
    .when(minimized.length > 0, (el) => el.child(div().text_size(10).text_color(t.dim).truncate()
      .child(`minimized: ${minimized.map((p) => p.name || p.title || p.program?.name || p.mod).join(", ")}`)));
}
