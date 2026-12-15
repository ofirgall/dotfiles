// Space and agent rows of the tree: connector text, focus highlight, toggle chevron and
// click wiring. gpui-kit only; the caller resolves segments and hands over handlers.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { segment } from "./segment.js";
import { nestZone } from "./cards.js";
import { DIM } from "../easymotion.js";

export const LINE_H = 22;
export const GAP_H = 8;
const MONO = "Menlo";

const chars = (s) => [...String(s ?? "")];

// What the connector column of a continuation line (line 2+ of a row) draws: rails keep
// running, the glyph's own columns stay blank unless the agents' rail passes by.
function continuation(row) {
  const c = row.connector;
  const rails = c.rails.map((r) => (r ? c.railGlyph : c.blank)).join("");
  // An agent row keeps the agents' rail; a worktree space keeps its own while more siblings follow.
  const own = row.kind === "agent" ? (c.lastAgent ? c.blank : c.agentRail)
    : row.node.depth >= 1 && !row.node.lastInGroup ? c.railGlyph : c.blank;
  return rails + (c.glyph == null ? "" : own);
}

function connectorText(text, theme, cfg) {
  return div().flex_none().font_family(MONO).whitespace_nowrap().text_color(cfg.colors.connector || theme.dim).child(text);
}

// Segments of a first line before its name token (the index, status glyph and gaps), or none.
function leading(segs) {
  const at = segs.findIndex((s) => s.token === "name" || s.token === "workspace");
  return at > 0 ? segs.slice(0, at) : [];
}

/**
 * Draws one space or agent row.
 * ctx = { theme, cfg, lines: Segment[][], idPrefix, focused, drop: "above"|"below"|"nest"|null, faded,
 *         toggle: { expanded: boolean }|null, trailing: Element[] (end of line 1), extra: [{before, body}] (more lines), link: (seg) ctx extras, on: { down, up, click, menu, toggle } }
 */
export function treeRow(row, ctx) {
  const { theme, cfg, lines, on } = ctx;
  const col = Math.min(row.highlightCol, chars(row.connector.prefix).length);
  const first = chars(row.connector.prefix);
  const rest = chars(continuation(row));
  const segCtx = { theme, cfg, focusedRow: row.focused, onRowClick: on.click, idPrefix: ctx.idPrefix };

  const before = v_flex().flex_none();
  const body = v_flex().flex_1().min_w(0);
  lines.forEach((segs, i) => {
    const cells = i === 0 ? first : rest;
    const at = Math.min(col, cells.length);
    before.child(h_flex().h(LINE_H).items_center().child(connectorText(cells.slice(0, at).join(""), theme, cfg)));
    const line = h_flex().h(LINE_H).items_center().gap(0).min_w(0).overflow_hidden();
    const tail = cells.slice(at).join("");
    if (tail) line.child(connectorText(tail, theme, cfg));
    // Lines after the first of a space start under its name: an invisible copy of what leads the name.
    if (i > 0 && row.kind === "space") {
      const lead = leading(lines[0]);
      if (lead.length) line.child(h_flex().flex_none().opacity(0).children(lead.map((s, k) => segment({ ...s, frames: null, link: null }, { ...segCtx, idPrefix: `${ctx.idPrefix}-pad-${i}-${k}` }))));
    }
    segs.forEach((s, k) => line.child(segment(s, { ...segCtx, idPrefix: `${ctx.idPrefix}-${i}-${k}` })));
    if (i === 0 && ctx.toggle) line.child(chevron(ctx, theme));
    if (i === 0 && ctx.trailing?.length) {
      if (segs[segs.length - 1]?.kind !== "spacer") line.child(div().flex_1().min_w(0));
      ctx.trailing.forEach((el) => line.child(el));
    }
    body.child(line);
  });
  // Lines under the agent's own (subagents, shells) share its highlight block.
  for (const x of ctx.extra ?? []) { before.child(x.before); body.child(x.body); }

  const hl = h_flex().flex_1().min_w(0).rounded(6).pr(6)
    .when(row.focused, (el) => el.bg(theme.selected))
    .when(!row.focused, (el) => el.hover((s) => s.bg(theme.hover)))
    .child(body);

  const el = h_flex().id(ctx.idPrefix).relative().flex_none().w_full().min_w(0)
    .when(ctx.faded, (e) => e.opacity(0.5))
    .when(Boolean(ctx.em?.mo.dim(ctx.em.key)), (e) => e.opacity(DIM))
    .when(ctx.drop === "above" || ctx.drop === "below", (e) => e.child(div().absolute().left(0).right(0).h(2).bg(theme.accent).when(ctx.drop === "below", (l) => l.bottom(0)).when(ctx.drop === "above", (l) => l.top(0))))
    .when(ctx.drop === "nest", (e) => e.child(nestZone(theme).rounded_r(6)))
    .child(before).child(hl);
  // Easymotion (tree style): the keycap over the row's leading edge.
  const cap = ctx.em?.mo.keycap(ctx.em.key, `em-${ctx.idPrefix}`);
  if (cap) el.child(div().absolute().left(0).top(2).child(cap));
  if (on.down) el.on_mouse_down("left", on.down);
  if (on.up) el.on_mouse_up("left", on.up);
  if (on.click) el.on_click(on.click);
  if (on.menu) el.on_mouse_down("right", on.menu);
  return el;
}

// The expand/collapse toggle at the end of a space's first line. It keeps its press
// from the row (a click must not select the space or start a drag).
function chevron(ctx, theme) {
  const open = ctx.toggle.expanded;
  const stop = (_e, cx) => cx.stop_propagation();
  return div().id(`${ctx.idPrefix}-toggle`).flex_none().ml(4).px(3).h(LINE_H - 4).flex().items_center().rounded(4)
    .cursor_pointer().text_color(theme.dim).hover((s) => s.bg(theme.hover).text_color(theme.foreground))
    .tooltip(open ? "Hide agents" : "Show agents")
    .on_mouse_down("left", stop)
    .on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); ctx.on.toggle(e, cx); })
    .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none());
}

/** A blank spacer row (row_gap and friends). */
export function gapRow(row) {
  return div().id(`gap-${row.key}`).h(GAP_H).flex_none().w_full();
}
