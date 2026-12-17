// Status glyph maps, frames, urgency and colors. Pure and self-contained: this file is copied
// byte-identically into tab-status (a mod cannot import from another mod's folder), so it may
// import only its own vendored ./agent-model/status.js (each mod vendors the same copy).

import { URGENCY, mostUrgent } from "./agent-model/status.js";
// URGENCY and mostUrgent live in agent-model/status.js; re-exported so callers keep one glyphs import.
export { URGENCY, mostUrgent };

export const STATUSES = ["blocked", "working", "done", "idle", "unknown"];

/** Fork "dots" style. */
export const DEFAULT_STATUS_GLYPHS = {
  blocked: "●",
  working: "●",
  done: "●",
  idle: "○",
  unknown: "·",
};

/** Most urgent first. Not the app's own tab.status order. */

/** nf-oct-repo_forked: marks a terminal running a forked Claude chat. */
export const DEFAULT_FORK_GLYPH = "\u{F402}";

/** The parent session id of a forked chat (`claude.forked_from` label), or null. */
export function forkOf(labels) {
  const v = labels && typeof labels === "object" ? labels["claude.forked_from"] : null;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

export const DEFAULT_ANIMATION_MS = 120;
export const MIN_ANIMATION_MS = 16;

function framesOf(value) {
  const list = Array.isArray(value) ? value : [value];
  return list.filter((f) => typeof f === "string" && f.length > 0);
}

/** raw: `{status: string | string[]}`. Returns `Record<Status, string[]>` where every status has
 *  at least one frame. Empty frames are dropped; a status left with none (or a non-string/array
 *  value) falls back to the default glyph. */
export function normalizeGlyphMap(raw) {
  const out = {};
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  for (const status of STATUSES) {
    const frames = status in src ? framesOf(src[status]) : [];
    out[status] = frames.length ? frames : [DEFAULT_STATUS_GLYPHS[status]];
  }
  return out;
}

/** `{ text, frames }`: text is the first frame; frames is set only when there are several (the
 *  renderer then animates natively with `.frames(frames, ms)`). An unknown status uses "unknown". */
export function glyphFor(map, status) {
  const frames =
    (map && (map[status] || map.unknown)) || [DEFAULT_STATUS_GLYPHS[status] || DEFAULT_STATUS_GLYPHS.unknown];
  return { text: frames[0], frames: frames.length > 1 ? frames.slice() : null };
}

/** colors[status] if set, else theme[status], else theme.unknown. */
export function statusColor(theme, colors, status) {
  const own = colors && colors[status];
  if (typeof own === "string" && own) return own;
  const t = theme || {};
  return t[status] || t.unknown || null;
}

/** Frame interval in ms: default 120, minimum 16. */
export function animationMs(raw) {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_ANIMATION_MS;
  return Math.max(MIN_ANIMATION_MS, Math.floor(raw));
}
