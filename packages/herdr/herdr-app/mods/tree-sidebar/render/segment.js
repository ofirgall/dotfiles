// One resolved token segment (see tokens.js) as an element: color, bold, dim, native
// animated glyphs, link underline and click modes. gpui-kit only; no `herdr` import.

import { div } from "gpui-kit";
import { parseClickMode, clickOpens } from "../links.js";

const modes = new Map();
const modeOf = (str) => {
  if (!modes.has(str)) modes.set(str, parseClickMode(str) ?? { mode: "click" });
  return modes.get(str);
};

/**
 * segment(seg, ctx) -> Element
 * ctx = { theme, cfg, focusedRow, onRowClick?: (e, cx) => void, idPrefix }
 * A link that the click mode lets through opens with cx.open_url and stops the click, so
 * the row behind it neither selects nor starts a drag. Any other click falls through to
 * the row (`onRowClick`, when given, is called for it, for rows that don't listen themselves).
 */
export function segment(seg, ctx) {
  const { theme, cfg } = ctx;
  if (seg.kind === "spacer") return div().flex_1().min_w(0);
  if (seg.token === "gap") return div().w(5).flex_none();

  const el = div().flex_none();
  if (seg.kind === "status") {
    el.font_family(cfg.glyph_font);
    if (seg.frames && seg.frames.length > 1) el.frames(seg.frames, cfg.status_animation_ms);
    else el.child(seg.text);
  } else {
    // Text gives way to its neighbours (an ellipsis) instead of pushing them out.
    el.flex_initial().min_w(0).truncate().child(seg.text);
  }
  el.text_color(seg.color || theme.foreground);
  if (seg.bold) el.font_bold();
  if (seg.dim) el.opacity(0.6);

  const click = cfg.token_link_click;
  if (seg.link && click !== "off") {
    const spec = modeOf(click);
    const url = seg.link;
    if (cfg.token_link_underline) el.underline();
    // A press and its release are part of the click: keep them from the row as well.
    const holds = (e, cx) => { if (clickOpens(spec, e.modifiers)) cx.stop_propagation(); };
    el.id(`${ctx.idPrefix}-${seg.token}`).cursor_pointer()
      .on_mouse_down("left", holds)
      .on_mouse_up("left", holds)
      .on_click((e, cx) => {
        if (clickOpens(spec, e.modifiers)) {
          cx.open_url(url);
          cx.stop_propagation();
        } else if (ctx.onRowClick) ctx.onRowClick(e, cx);
      });
  }
  return el;
}
