// An agent's status mark, as tree-sidebar's agent rows draw it: the TUI's sand while working, a
// pulsing dot when blocked, a filled check when done, a hollow one when idle. Copied
// byte-identically into pull-requests/ (pull-requests/test/pr-card-sync.test.js keeps the copies
// equal), with motion.js, so the PR hover card draws a linked agent's status the same way in both
// mods. The look (colors, check size) comes in through the arguments; tree-sidebar publishes its
// own as the shared `tree-sidebar.status-look` (STATUS_LOOK_KEY).

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { SAND, SAND_MS, staggered } from "./motion.js";

export const STATUS_LOOK_KEY = "tree-sidebar.status-look";
const MONO = "Nerdwand Mono";
const ICONS = "mods/tree-sidebar/icons";

/** opts: { status, color, dim (the unknown dot's color), alpha(color, a), size, key (staggers
 *  the sand so working rows do not move in step), check (the check icons' size) }. */
export function statusMark({ status, color, dim, alpha, size = 12, key = null, check = size + 1 }) {
  const box = (s = size) => h_flex().flex_none().size(s).items_center().justify_center();
  switch (status) {
    case "working":
      // Built like the subagent dots: a width-only box, so the glyph's own line height shows it.
      return h_flex().flex_none().w(size + 1).justify_center()
        .child(div().font_family(MONO).text_size(size + 1).text_color(color).frames(staggered(SAND, key), SAND_MS));
    case "blocked":
      return box().relative()
        .child(div().absolute().size(size).rounded(size / 2).bg(alpha(color, 0.35)).loop("opacity", { from: 0, to: 1, period: 1400 }))
        .child(div().size(Math.round(size * 0.55)).rounded(size).bg(color));
    case "done":
      return box(Math.max(size, check)).child(svg(`${ICONS}/check-circle-filled.svg`).size(check).text_color(color));
    case "idle":
      return box(Math.max(size, check)).child(svg(`${ICONS}/check-circle-hollow.svg`).size(check).text_color(color));
    default:
      return box().child(div().size(4).rounded(2).bg(dim));
  }
}
