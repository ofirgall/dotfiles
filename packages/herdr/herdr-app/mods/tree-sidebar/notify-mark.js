// The notify mod's watch mark on a space row (the TUI's $notify token). Pure.

export const NOTIFY_KEY = "notify.watched";
export const NOTIFY_GLYPH = "\u{EB7C}";
export const NOTIFY_COLOR = "#f8921a";

/** Ids of the spaces with a watched terminal. watched: shared("notify.watched"). */
export function watchedSpaces(watched, paneList, spaceList) {
  const set = new Set(Array.isArray(watched) ? watched : []);
  const out = new Set();
  if (!set.size) return out;
  const spaceOfTab = new Map();
  for (const s of spaceList) for (const t of s.tabs ?? []) spaceOfTab.set(t.id, s.id);
  for (const p of paneList) {
    if (p.terminal && set.has(p.terminal) && spaceOfTab.has(p.tab)) out.add(spaceOfTab.get(p.tab));
  }
  return out;
}
