// What the tab strip draws in Chats mode. Pure: no imports. tree-sidebar publishes `tree-sidebar.card-strip`
// ({ card, chats: [{ id, index, title, status, terminal, worktree }], terminal, focus }) for the focused chat's card.

/** The terminal's own status mark: the most urgent status among the agents at `terminal`, else `fallback`. */
export function chatStatus(agents, terminal, skip, order, fallback = null) {
  const found = [];
  for (const a of agents ?? []) if (a && a.address === terminal && !(skip && skip.has(a.address))) found.push(a.status);
  return order(found) ?? fallback;
}

/** The shells pill's id in the pill list (the chats' ids are row ids, never this). */
export const SHELLS = "shells";

const usable = (strip) => Boolean(strip && Array.isArray(strip.chats) && strip.chats.length);

/**
 * pillPlan({ mode, strip, last, focusedTerminal, tabs, panes }) -> null | { strip, chats, selected, shells }
 * null: draw the space's tabs as always (not Chats mode, no strip, an empty one, or a stale one: published for another
 * terminal than the one focused now, or whose focused chat is not in its list). Else one pill per chat of the strip,
 * `selected` the focused chat's id, and `shells` the active space's tabs with no pane whose terminal is a strip chat's
 * (they fold into the shells pill).
 * A shell focused (tree-sidebar publishes no strip for it): `last`, the strip drawn before, stays when the focused
 * terminal's tab is one of its shells and one of its chats runs in this space; `selected` is then SHELLS.
 */
export function pillPlan({ mode, strip, last, focusedTerminal, tabs, panes }) {
  if (mode !== "chats" || focusedTerminal == null) return null;
  if (usable(strip) && strip.terminal === focusedTerminal && strip.chats.some((c) => c.id === strip.focus))
    return { strip, chats: strip.chats, selected: strip.focus, shells: foldedTabs(strip, tabs, panes) };
  if (!usable(last)) return null;
  const tab = (panes ?? []).find((p) => p.terminal === focusedTerminal)?.tab;
  const shells = foldedTabs(last, tabs, panes);
  if (tab == null || !shells.some((t) => t.id === tab)) return null;
  const here = new Set((tabs ?? []).map((t) => t.id));
  const chats = new Set(last.chats.map((c) => c.terminal));
  if (!(panes ?? []).some((p) => here.has(p.tab) && chats.has(p.terminal))) return null;
  return { strip: last, chats: last.chats, selected: SHELLS, shells };
}

/** The shell tab the shells pill names: the active one, else the one last shown, else the first. */
export function shellShown(shells, remembered) {
  return shells.find((t) => t.active) ?? shells.find((t) => t.id === remembered) ?? shells[0] ?? null;
}

/** The tabs (of the active space) that hold no pane running a chat of the strip. */
export function foldedTabs(strip, tabs, panes) {
  const chat = new Set((strip?.chats ?? []).map((c) => c.terminal));
  if (strip?.terminal) chat.add(strip.terminal);
  const busy = new Set();
  for (const p of panes ?? []) if (p.terminal && chat.has(p.terminal)) busy.add(p.tab);
  return (tabs ?? []).filter((t) => !busy.has(t.id));
}
