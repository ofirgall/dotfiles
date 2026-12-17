// Mod-local until @herdr/agent-model gains spaceFor (see agent-model/fork.js); then import it from there and delete this file.
/**
 * The space to resume a chat in that no terminal runs: a local space with a pane in `folder` itself,
 * else one with a pane under it, else one whose pane `folder` is under (never the home folder).
 * First in space order wins. Null: open a new space.
 */
export function spaceFor(folder, spaces, panes, home) {
  if (!folder) return null;
  const strip = (p) => String(p ?? "").replace(/\/+$/, "");
  const f = strip(folder), h = strip(home);
  const local = (spaces ?? []).filter((s) => !s.machine);
  const rank = (cwd) => {
    const c = strip(cwd);
    if (!c) return 0;
    if (c === f) return 3;
    if (c.startsWith(`${f}/`)) return 2;
    if (c !== h && f.startsWith(`${c}/`)) return 1;
    return 0;
  };
  let best = null, bestRank = 0;
  for (const s of local) {
    // panes() name their tab, not their space: a space's panes are those in its tabs.
    const tabs = new Set((s.tabs ?? []).map((t) => t.id));
    const r = Math.max(0, ...(panes ?? []).filter((p) => p.space === s.id || tabs.has(p.tab)).map((p) => rank(p.cwd)));
    if (r > bestRank) { best = s.id; bestRank = r; }
  }
  return best;
}
