// Tab names share the bar: whole while every tab fits, else long names are cut at the widest
// common cap that fits (never under NAME_FLOOR; past that the bar scrolls).

export const NAME_FLOOR = 100;
// One letter of the tab font (monospace at 12.8 px), so a name's width is its length times this.
export const CHAR_PX = 7.7;
// A few px spare: each drawn element snaps to whole pixels.
const SPARE = 6;

/**
 * The widest cap (px) for every tab's name so all tabs fit in `view` px; Infinity when whole
 * names fit. `tabs`: [{ chrome, name }]: the tab's width without its name, and the name's full
 * width. NAME_FLOOR while anything is unmeasured. Pure.
 */
export function nameCap(tabs, view, gap = 0, floor = NAME_FLOOR) {
  if (!view || tabs.some((x) => x.chrome == null)) return floor;
  const room = view - SPARE - tabs.reduce((sum, x) => sum + x.chrome, 0) - gap * Math.max(0, tabs.length - 1);
  const names = tabs.map((x) => x.name).sort((a, b) => a - b);
  // Water-fill: names shorter than the cap stay whole, the rest share what is left.
  let left = room;
  for (let i = 0; i < names.length; i++) {
    const cap = left / (names.length - i);
    if (cap < names[i]) return Math.max(floor, Math.floor(cap));
    left -= names[i];
  }
  return Infinity;
}
