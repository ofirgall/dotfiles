// Per-tab agent status for the tab bar. Pure: no imports outside this mod folder.
import { DEFAULT_FORK_GLYPH, animationMs, glyphFor, mostUrgent, normalizeGlyphMap, statusColor } from "./glyphs.js";

/** The most urgent status (blocked > working > done > idle) among the agents in `tabId`, or null.
 *  `skip` (optional Set of addresses) drops agents such as kept sub-agents. Not tab.status, whose
 *  order is blocked > done > working > idle. */
export function tabStatus(agents, tabId, skip) {
  if (!Array.isArray(agents)) return null;
  const found = [];
  for (const a of agents) {
    if (!a || a.tab !== tabId) continue;
    if (skip && skip.has(a.address)) continue;
    found.push(a.status);
  }
  return mostUrgent(found);
}

export const DEFAULT_PROPS = { status_glyphs: {}, status_animation_ms: 120, glyph_font: "JetBrainsMono Nerd Font", fork_glyph: DEFAULT_FORK_GLYPH, glyph_position: "before", status_colors: {}, inactive_dim: 0, fg: null, review_color: "#f5c04a", active_fill: null, glyph_size: 12 };

/** raw: the mod's layout props. Invalid values fall back to the defaults. */
export function resolveProps(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  const dim = typeof p.inactive_dim === "number" && Number.isFinite(p.inactive_dim) ? p.inactive_dim : DEFAULT_PROPS.inactive_dim;
  const colors = p.status_colors && typeof p.status_colors === "object" && !Array.isArray(p.status_colors) ? p.status_colors : {};
  return {
    glyphs: normalizeGlyphMap(p.status_glyphs),
    animationMs: animationMs(p.status_animation_ms),
    font: typeof p.glyph_font === "string" && p.glyph_font.trim() ? p.glyph_font.trim() : DEFAULT_PROPS.glyph_font,
    forkGlyph: typeof p.fork_glyph === "string" ? p.fork_glyph.trim() : DEFAULT_PROPS.fork_glyph,
    position: p.glyph_position === "after" ? "after" : "before",
    colors,
    dim: Math.min(100, Math.max(0, Math.round(dim))),
    fg: parseHex(p.fg) ? p.fg.trim() : null,
    // The selected tab's fill (#rrggbb or #rrggbbaa); unset: the foreground at 7.5%.
    activeFill: parseHex(p.active_fill) ? p.active_fill.trim() : null,
    // An .svg glyph's size in px (6 to 24).
    glyphSize: typeof p.glyph_size === "number" && p.glyph_size >= 6 && p.glyph_size <= 24 ? p.glyph_size : DEFAULT_PROPS.glyph_size,
    reviewColor: typeof p.review_color === "string" && p.review_color.trim() ? p.review_color.trim() : DEFAULT_PROPS.review_color,
  };
}

function parseHex(c) {
  const m = typeof c === "string" ? /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim()) : null;
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const hex = (rgb) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** `color` faded toward `base` by `pct` percent (fork blend_color). Unparseable input returns `color`. */
export function blendHex(color, base, pct) {
  const a = parseHex(color), b = parseHex(base);
  if (!a || !b) return color;
  const t = Math.min(100, Math.max(0, pct)) / 100;
  return hex(a.map((v, i) => v * (1 - t) + b[i] * t));
}

function luminance(rgb) {
  const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
}

function contrast(a, b) {
  const [hi, lo] = luminance(a) >= luminance(b) ? [a, b] : [b, a];
  return (luminance(hi) + 0.05) / (luminance(lo) + 0.05);
}

/** Whichever of `a` / `b` reads better on `bg`; `a` when a color cannot be parsed. */
export function readableFg(bg, a, b) {
  const c = parseHex(bg), x = parseHex(a), y = parseHex(b);
  if (!c || !x || !y) return a;
  return contrast(c, x) >= contrast(c, y) ? a : b;
}

/** The look of a tab with agent status `status`: `{bg, fg, glyph:{text,frames}}`, or null for a tab
 *  without one. The background is the status color, faded toward `base` (the plain tab color)
 *  by `dim` percent when the tab is not active. */
export function tabLook(status, theme, props, active, base) {
  if (!status) return null;
  const color = statusColor(theme, props.colors, status);
  if (!color) return null;
  const bg = active || props.dim === 0 ? color : blendHex(color, base, props.dim);
  // Fixed `fg` prop, else whichever of the theme's light and dark reads better.
  const fg = props.fg ?? readableFg(bg, theme.foreground, theme.background);
  return { bg, fg, glyph: glyphFor(props.glyphs, status) };
}

// The notify mod's watch mark (tree-sidebar's notify-mark.js has the same).
export const NOTIFY_KEY = "notify.watched";
export const NOTIFY_GLYPH = "\u{EB7C}";
export const NOTIFY_COLOR = "#f8921a";

/** Ids of the tabs with a watched terminal. watched: shared("notify.watched"). */
export function watchedTabs(watched, paneList) {
  const set = new Set(Array.isArray(watched) ? watched : []);
  const out = new Set();
  if (!set.size) return out;
  for (const p of paneList) if (p.terminal && set.has(p.terminal)) out.add(p.tab);
  return out;
}

/** A zoomed tab's mark (nf-md-telescope), after its name. */
export const ZOOM_GLYPH = "\u{F0B4E}";
export const ZOOM_COLOR = "#ae81ff";

/** Codediff review glyphs: in progress (nf-cod-git_pull_request) and done (nf-oct-check). */
export const REVIEW_GLYPH = "\u{EA64}";
export const REVIEW_DONE_GLYPH = "\u{F42E}";

/** A tab's codediff review progress: `{ left, total }` summed over its terminals' `codediff.left`
 *  / `codediff.total` labels (any program, set by the editor), or null without one. */
export function tabReview(paneList, labelsOf, tabId) {
  let left = 0, total = 0;
  for (const p of paneList ?? []) {
    if (p.tab !== tabId || !p.terminal) continue;
    const l = labelsOf.get(p.terminal);
    const a = Number.parseInt(l?.["codediff.left"], 10), b = Number.parseInt(l?.["codediff.total"], 10);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b <= 0) continue;
    left += Math.min(a, b); total += b;
  }
  return total > 0 ? { left, total } : null;
}
