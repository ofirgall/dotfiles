// What the tab strip draws in Chats mode. Pure: no imports. tree-sidebar publishes `tree-sidebar.card-strip`
// ({ card, chats: [{ id, index, title, status, terminal, worktree }], terminal, focus }) for the focused chat's card.

/** The terminal's own status mark: the most urgent status among the agents at `terminal`, else `fallback`. */
export function chatStatus(agents, terminal, skip, order, fallback = null) {
  const found = [];
  for (const a of agents ?? []) if (a && a.address === terminal && !(skip && skip.has(a.address))) found.push(a.status);
  return order(found) ?? fallback;
}

/**
 * pillPlan({ mode, strip, focusedTerminal, tabs, panes }) -> null | { chats, selected, shells }
 * null: draw the space's tabs as always (not Chats mode, no strip, an empty one, or a stale one: published for another
 * terminal than the one focused now, or whose focused chat is not in its list). Else one pill per chat of the strip,
 * `selected` the focused chat's id, and `shells` the active space's tabs with no pane whose terminal is a strip chat's
 * (they fold into the shells pill).
 */
export function pillPlan({ mode, strip, focusedTerminal, tabs, panes }) {
  if (mode !== "chats" || !strip || !Array.isArray(strip.chats) || !strip.chats.length) return null;
  if (focusedTerminal == null || strip.terminal !== focusedTerminal) return null;
  if (!strip.chats.some((c) => c.id === strip.focus)) return null;
  return { chats: strip.chats, selected: strip.focus, shells: foldedTabs(strip, tabs, panes) };
}

/** The tabs (of the active space) that hold no pane running a chat of the strip. */
export function foldedTabs(strip, tabs, panes) {
  const chat = new Set((strip?.chats ?? []).map((c) => c.terminal));
  if (strip?.terminal) chat.add(strip.terminal);
  const busy = new Set();
  for (const p of panes ?? []) if (p.terminal && chat.has(p.terminal)) busy.add(p.tab);
  return (tabs ?? []).filter((t) => !busy.has(t.id));
}
