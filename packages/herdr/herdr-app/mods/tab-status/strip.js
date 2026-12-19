// What the tab strip draws in Chats mode. Pure: no imports. tree-sidebar publishes `tree-sidebar.card-strip`
// ({ card, chats: [{ id, index, title, status, terminal, worktree }], terminal, focus }) for the focused chat's card.

/** The terminal's own status mark: the most urgent status among the agents at `terminal`, else `fallback`. */
export function chatStatus(agents, terminal, skip, order, fallback = null) {
  const found = [];
  for (const a of agents ?? []) if (a && a.address === terminal && !(skip && skip.has(a.address))) found.push(a.status);
  return order(found) ?? fallback;
}

const usable = (strip) => Boolean(strip && Array.isArray(strip.chats) && strip.chats.length);

/**
 * shellsOf(strip, spaces, panes) -> Map<chat id, tab[]>
 * Each chat's shells: the tabs of the space its terminal runs in that hold no pane of a strip chat (nor the strip's
 * focused terminal). Chats sharing a space list the same shells; a chat with none (or no pane found) gets [].
 */
export function shellsOf(strip, spaces, panes) {
  const chat = new Set((strip?.chats ?? []).map((c) => c.terminal));
  if (strip?.terminal) chat.add(strip.terminal);
  const tabOf = new Map(), busy = new Set();
  for (const p of panes ?? []) {
    if (p.terminal && !tabOf.has(p.terminal)) tabOf.set(p.terminal, p.tab);
    if (p.terminal && chat.has(p.terminal)) busy.add(p.tab);
  }
  const out = new Map();
  for (const c of strip?.chats ?? []) {
    const tab = tabOf.get(c.terminal);
    const space = tab == null ? null : (spaces ?? []).find((s) => (s.tabs ?? []).some((t) => t.id === tab));
    out.set(c.id, space ? space.tabs.filter((t) => !busy.has(t.id)) : []);
  }
  return out;
}

/**
 * pillPlan({ mode, strip, last, focusedTerminal, spaces, panes }) -> null | { strip, chats, selected, shells, shell }
 * null: draw the space's tabs as always (not Chats mode, no strip, an empty one, or a stale one: published for another
 * terminal than the one focused now, or whose focused chat is not in its list). Else one pill per chat of the strip,
 * `selected` the focused chat's id and `shells` each chat's shells (shellsOf), drawn as a count on its pill.
 * A shell focused (tree-sidebar publishes no strip for it): `last`, the strip drawn before, stays when the focused
 * terminal's tab is a shell of one of its chats; that chat is `selected` and `shell` the focused tab's id.
 */
export function pillPlan({ mode, strip, last, focusedTerminal, spaces, panes }) {
  if (mode !== "chats" || focusedTerminal == null) return null;
  if (usable(strip) && strip.terminal === focusedTerminal && strip.chats.some((c) => c.id === strip.focus))
    return { strip, chats: strip.chats, selected: strip.focus, shells: shellsOf(strip, spaces, panes), shell: null };
  if (!usable(last)) return null;
  const tab = (panes ?? []).find((p) => p.terminal === focusedTerminal)?.tab;
  if (tab == null) return null;
  const shells = shellsOf(last, spaces, panes);
  const owner = last.chats.find((c) => shells.get(c.id).some((t) => t.id === tab));
  return owner ? { strip: last, chats: last.chats, selected: owner.id, shells, shell: tab } : null;
}

/**
 * withLeaving(entries, leaving) -> entries with the leaving shell pills put back where they were: each after the last
 * pill of its chat's block (the chat and the shells after it), marked `leaving`; one whose chat is gone is dropped.
 * entries: [{ key, chat } | { key, tab, owner }]; leaving: [{ key, tab, owner, n }]. Pure.
 */
export function withLeaving(entries, leaving) {
  const out = entries.slice();
  for (const g of leaving ?? []) {
    let at = -1;
    out.forEach((e, i) => { if (e.key === g.owner || e.owner === g.owner) at = i; });
    if (at >= 0) out.splice(at + 1, 0, { ...g, leaving: true });
  }
  return out;
}
