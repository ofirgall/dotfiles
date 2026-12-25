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
 * pillPlan({ mode, strip, last, focusedTerminal, spaces, panes, running? }) -> null | { strip, chats, selected, shells, shell }
 * null: draw the space's tabs as always (not Chats mode, no chat or shell of it focused). Else one pill per chat,
 * `selected` the focused chat's id and `shells` each chat's shells (shellsOf), drawn as a count on its pill.
 * A strip published for the focused terminal is used (its focused chat not in its list: as a shell, below).
 * One published for another terminal, or none (a hidden sidebar publishes nothing new): the focused terminal is looked
 * for among its chats, then among `last`'s (the strip drawn before).
 * A shell focused (tree-sidebar publishes no strip for it): `last` stays when the focused terminal's tab is a shell of
 * one of its chats; that chat is `selected` and `shell` the focused tab's id.
 * `running` (terminal addresses, absent: all): only chats on one of these stay, as a hidden sidebar's strip keeps ended
 * ones. `strip` in the result is the one the pills came from, whole: what the caller remembers as `last`.
 */
export function pillPlan({ mode, strip, last, focusedTerminal, spaces, panes, running }) {
  if (mode !== "chats" || focusedTerminal == null) return null;
  const fresh = usable(strip) && strip.terminal === focusedTerminal;
  const up = running && new Set(running);
  if (fresh && strip.chats.some((c) => c.id === strip.focus)) {
    // The focused chat stays whatever `running` says: it may be focused on its second terminal.
    const chats = up ? strip.chats.filter((c) => c.id === strip.focus || up.has(c.terminal)) : strip.chats;
    return { strip, chats, selected: strip.focus, shells: shellsOf({ ...strip, chats }, spaces, panes), shell: null };
  }
  const alive = (s) => (up ? s.chats.filter((c) => up.has(c.terminal)) : s.chats);
  if (!fresh) {
    for (const s of [strip, last]) {
      if (!usable(s)) continue;
      const chats = alive(s), found = chats.find((c) => c.terminal === focusedTerminal);
      if (found) return { strip: s, chats, selected: found.id, shells: shellsOf({ chats }, spaces, panes), shell: null };
    }
  }
  if (!usable(last)) return null;
  const tab = (panes ?? []).find((p) => p.terminal === focusedTerminal)?.tab;
  if (tab == null) return null;
  const chats = alive(last);
  // The strip's own focused terminal counts as a chat's (not a shell) only while it runs.
  const shells = shellsOf({ chats, terminal: up && !up.has(last.terminal) ? null : last.terminal }, spaces, panes);
  const owner = chats.find((c) => shells.get(c.id).some((t) => t.id === tab));
  return owner ? { strip: last, chats, selected: owner.id, shells, shell: tab } : null;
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
