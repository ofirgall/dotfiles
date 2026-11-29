// Pure helpers for the cards style (render/cards.js). No imports from the app.

/** `#rrggbb` with an alpha (0..1) as `#rrggbbaa`; anything else is returned unchanged. */
export function alpha(color, a) {
  const m = typeof color === "string" ? /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(color.trim()) : null;
  if (!m) return color;
  const v = Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, "0");
  return `#${m[1]}${v}`;
}

// Spinner and status marks programs put in front of their terminal title.
const TITLE_MARKS = /^[\s⠀-⣿✳✻✽✶✢·*•◐◓◑◒⠂⠐]+/u;

/** The first letter (or leading emoji) of a name, for a space tile. */
export function initial(name) {
  const s = String(name ?? "").trim();
  const emoji = /^\p{Extended_Pictographic}️?/u.exec(s);
  if (emoji) return emoji[0];
  return ([...s][0] ?? "?").toUpperCase();
}

/**
 * What an agent row says: `name` (pane name, else a named tab, else the program) and `detail`
 * (the terminal title the program set, when it says something the name doesn't).
 * a: the tree's AgentNode; program: the app's Program for its terminal (may be null).
 */
export function agentText(a, program) {
  const programName = program?.name || a.app || "agent";
  const tab = typeof a.tabName === "string" && a.tabName.trim() && !/^\d+$/.test(a.tabName.trim()) ? a.tabName.trim() : null;
  const name = a.paneName || tab || programName;
  const title = String(a.title ?? "").replace(TITLE_MARKS, "").trim();
  const same = (x) => x && title.toLowerCase() === String(x).toLowerCase();
  const detail = title && !same(name) && !same(programName) && !same(a.app) && !same(a.address) ? title : null;
  return { name, detail, programName };
}

/** Coarse age for an agent's status: 45s, 3m, 2h, 4d; null when unknown. */
export function age(sinceMs, nowMs) {
  if (typeof sinceMs !== "number" || !Number.isFinite(sinceMs)) return null;
  const s = Math.max(0, Math.floor((nowMs - sinceMs) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/**
 * Groups the tree's flat list (worktree spaces follow their main space at depth 1) into
 * [{ main, worktrees }] in display order.
 */
export function cardGroups(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.depth > 0 && out.length) out[out.length - 1].worktrees.push(n);
    else out.push({ main: n, worktrees: [] });
  }
  return out;
}

/** Status counts of a space's agents, most urgent first: [{status, count}]. */
export function statusSummary(agents) {
  const order = ["blocked", "working", "done", "idle"];
  const counts = new Map();
  for (const a of agents) counts.set(a.status, (counts.get(a.status) ?? 0) + 1);
  return order.filter((s) => counts.has(s)).map((status) => ({ status, count: counts.get(status) }));
}
