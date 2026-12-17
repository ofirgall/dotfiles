// Agent status: urgency order, counts, and the shared-label rules of docs/labels.md. Pure.

/** Most urgent first. Not the app's own tab.status order. */
export const URGENCY = ["blocked", "working", "done", "idle"];

/** The "done" green every client uses. */
export const DONE_COLOR = "#3fb97f";

/**
 * The most urgent status (blocked > working > done > idle), or null when none qualifies.
 * @param {string[] | undefined} statuses
 * @returns {string | null}
 */
export function mostUrgent(statuses) {
  if (!Array.isArray(statuses)) return null;
  for (const s of URGENCY) if (statuses.includes(s)) return s;
  return null;
}

/**
 * Status counts of a space's agents, most urgent first.
 * @param {{ status?: string | null }[]} agents
 * @returns {{ status: string, count: number }[]}
 */
export function statusSummary(agents) {
  const counts = new Map();
  for (const a of agents) counts.set(a.status, (counts.get(a.status) ?? 0) + 1);
  return URGENCY.filter((s) => counts.has(s)).map((status) => ({ status, count: counts.get(status) }));
}

/**
 * An agent terminal's codediff review progress from the `codediff.left` / `codediff.total` labels:
 * `{ left, total }`, or null without a review open.
 * @param {Record<string, string> | null | undefined} labels
 * @returns {{ left: number, total: number } | null}
 */
export function reviewProgress(labels) {
  const left = Number.parseInt(labels?.["codediff.left"], 10);
  const total = Number.parseInt(labels?.["codediff.total"], 10);
  if (!Number.isFinite(left) || !Number.isFinite(total) || left < 0 || total <= 0) return null;
  return { left: Math.min(left, total), total };
}

/**
 * Where an agent shows, by `docs/labels.md`: `blocked`/`error` → "needs-you"; `working` →
 * "working"; otherwise "done" when `turn > herdr.seen`, else "idle". Without a usable
 * `herdr.seen` label (a missing label is not 0) the answer is null: use your own seen rules.
 * @param {{ status?: string | null, turn?: number | null, labels?: Record<string, string> | null }} agent
 * @returns {"needs-you" | "working" | "done" | "idle" | null}
 */
export function inboxGroup({ status, turn, labels } = {}) {
  if (status === "blocked" || status === "error") return "needs-you";
  if (status === "working") return "working";
  const raw = labels?.["herdr.seen"];
  if (typeof raw !== "string" || !/^\d+$/.test(raw.trim()) || !Number.isFinite(turn)) return null;
  return /** @type {number} */ (turn) > Number.parseInt(raw, 10) ? "done" : "idle";
}

/**
 * Pinned: `herdr.pinned` present and non-empty.
 * @param {Record<string, string> | null | undefined} labels
 * @returns {boolean}
 */
export function isPinned(labels) {
  const v = labels?.["herdr.pinned"];
  return typeof v === "string" && v !== "";
}
