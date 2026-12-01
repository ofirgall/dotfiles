// The herdr TUI's status animations, as frame lists for gpui-kit's `.frames(list, ms)`. Pure.

/** Working agents: the TUI's sand. Dots pile up to a full cell, hold, drain back and rest. */
export const SAND = [..."⠁⠂⠄⡀⡈⡐⡠⣀⣁⣂⣄⣌⣔⣤⣥⣦⣮⣶⣷⣿⣿⣿⣿⣿⣷⣶⣮⣦⣥⣤⣔⣌⣄⣂⣁⣀⡠⡐⡈⡀⠄⠂⠁⠁⠁"];
export const SAND_MS = 80;

/** Running subagents: the TUI's three-dot snake. */
export const DOTS = [..."⠙⠸⢰⣠⣄⡆⠇⠋"];
export const DOTS_MS = 160;

/** `frames` started at a step picked from `key`, so rows sharing one clock do not move in step
 *  (the TUI's `stagger = true`). The same key always gets the same step. */
export function staggered(frames, key) {
  if (!frames.length || key == null) return frames;
  let h = 0;
  for (const ch of String(key)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const at = h % frames.length;
  return at ? frames.slice(at).concat(frames.slice(0, at)) : frames;
}
