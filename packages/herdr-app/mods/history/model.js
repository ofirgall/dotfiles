// Last space, and last tab per space (tmux last-session / last-window). No imports from the app.

/** A fresh history. */
export const empty = () => ({ spaces: {}, tabs: {} });

// Remembers `value` under `key`: the one before it becomes `prev`.
function step(map, key, value) {
  const h = map[key];
  if (!value || h?.cur === value) return;
  map[key] = { cur: value, prev: h?.cur ?? null };
}

/** Records what has the focus now. f: focused() (space, tab). */
export function record(h, f) {
  if (!f?.space || !f.tab) return h;
  step(h.spaces, "", f.space);
  step(h.tabs, f.space, f.tab);
  return h;
}

/** The tab to go back to in the focused space, if it still exists. */
export function lastTab(h, f, tabExists) {
  const prev = h.tabs[f?.space]?.prev;
  return prev && prev !== f.tab && tabExists(prev) ? prev : null;
}

/** The space to go back to, if it still exists. */
export function lastSpace(h, f, spaceExists) {
  const prev = h.spaces[""]?.prev;
  return prev && prev !== f?.space && spaceExists(prev) ? prev : null;
}
