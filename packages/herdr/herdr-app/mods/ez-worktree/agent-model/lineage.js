// Fork lineage for the agent hover card (pure): claude-forks.tsv, written by herdr-transcript.sh
// when a fork's session starts (mods/fork launches it), has one row per fork:
// child⇥parent⇥epoch-ms⇥child transcript⇥parent transcript.

/** At most this many forks are listed on a card. */
export const MAX_FORKS = 8;

/** The tsv's rows, first row per child kept (the hook and a retry could both write). */
export function parseForks(tsv) {
  const seen = new Set();
  const out = [];
  for (const line of String(tsv ?? "").split("\n")) {
    const [child, parent, at, childPath, parentPath] = line.split("\t");
    if (!child || !parent || seen.has(child)) continue;
    seen.add(child);
    const t = Number(at);
    out.push({ child, parent, at: Number.isFinite(t) ? t : 0, childPath: childPath?.trim() || null, parentPath: parentPath?.trim() || null });
  }
  return out;
}

/**
 * Session `id`'s parent ({ id, transcript }, or null) and forks (newest first, at most
 * MAX_FORKS; `more` counts the rest).
 */
export function lineageOf(rows, id) {
  if (!id) return { parent: null, forks: [], more: 0 };
  const own = rows.find((r) => r.child === id);
  const parent = own ? { id: own.parent, transcript: own.parentPath } : null;
  const all = rows.filter((r) => r.parent === id).sort((a, b) => b.at - a.at).map((r) => ({ id: r.child, transcript: r.childPath }));
  return { parent, forks: all.slice(0, MAX_FORKS), more: Math.max(0, all.length - MAX_FORKS) };
}

/** A linked chat's label: its title, else the start of its last prompt, else a short id. */
export function linkLabel(id, peek) {
  if (peek?.title) return peek.title;
  const p = typeof peek?.prompt === "string" ? peek.prompt.replace(/\s+/g, " ").trim() : "";
  if (p) return p.length > 48 ? `${p.slice(0, 47)}…` : p;
  return String(id ?? "").slice(0, 8);
}

/** Whether a terminal runs session `id` (its `claude.transcript` label ends in `<id>.jsonl`). */
export function isRunning(id, terminals) {
  if (!id) return false;
  return (terminals ?? []).some((t) => {
    const p = t?.labels?.["claude.transcript"];
    return typeof p === "string" && p.endsWith(`/${id}.jsonl`);
  });
}

/** The fork lineage file under a machine's `<state>` folder (see `tools.parseMachineEnv`). */
export function forksFile(stateDir) {
  return `${String(stateDir ?? "").replace(/\/+$/, "")}/herdr-app/claude-forks.tsv`;
}
