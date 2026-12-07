// Tab names are cut at NAME_CAP only when the bar can't show every tab with its whole name.

export const NAME_CAP = 170;

/**
 * Whether every tab fits in `view` px with its whole name: each tab's measured width, with its
 * name's drawn width swapped for the name's full width. `tabs`: [{ tab, drawn, full }] in px
 * (`full` may be an estimate for a name only seen cut). False while anything is unmeasured. Pure.
 */
export function fitsWhole(tabs, view, gap = 0) {
  if (!view || tabs.some((x) => x.tab == null || x.drawn == null || x.full == null)) return false;
  const total = tabs.reduce((sum, x) => sum + x.tab - x.drawn + x.full, 0) + gap * Math.max(0, tabs.length - 1);
  return total <= view + 0.5;
}
