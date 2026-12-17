// Prop schema, defaults and validation. Pure.
import { DEFAULT_FORK_GLYPH, normalizeGlyphMap, animationMs } from "./glyphs.js";

export const SPACE_TOKENS = ["index", "name", "workspace", "status", "state_icon", "state_text", "branch", "git_status", "spacer"];
export const AGENT_TOKENS = [
  "agent_index", "agent_index_focused", "name", "workspace", "tab", "tab_stripped", "status", "state_icon",
  "state_text", "title", "terminal_title", "pane", "agent", "spacer",
];

export const MAX_INDEX_FORMAT_CHARS = 16;
export const MAX_TAB_PREFIX_CHARS = 32;

export const DEFAULTS = {
  space_rows: [["status", "name"], ["branch", "git_status"]],
  agent_rows: [["status", "tab"]],
  style: "tree",
  agent_children: "expanded",
  show_space_status: true,
  show_default_branch: false,
  row_gap: 0,
  subspace_row_gap: 0,
  row_gap_after_agents_only: false,
  group_gap: null,
  compact_tree: true,
  focused_row_style: "fill", // the focused agent row: "fill" or "fade"
  focused_agent_bold: false, // the focused agent's title in bold
  space_weight: 700, // a main space's name font weight (100 to 900)
  space_active_weight: 700, // the active main space's name font weight
  worktree_weight: 400, // a worktree space's name font weight (100 to 900; 700 is bold)
  worktree_active_weight: 400, // the active worktree space's name font weight
  // With focused_row_style "fade": reach and start in percent of the row width, curve the falloff
  // exponent, end the alpha left past reach (0 to 1), edge a solid left bar in px.
  focused_row_fade: { reach: 100, start: 0, curve: 1, end: 0, edge: 0 },
  worktree_spaces: true,
  tree_worktrees: { branch: "├─", last: "└─", rail: "│" },
  tree_agents: { branch: "├─", last: "└─", rail: "│" },
  connector_width: 2,
  highlight_from: "row",
  status_glyphs: {},
  status_animation_ms: 120,
  glyph_font: "JetBrainsMono Nerd Font",
  fork_glyph: DEFAULT_FORK_GLYPH,
  token_link_click: "click",
  token_link_underline: true,
  colors: {},
  text_sizes: {},
  subagent_linger_ms: 30000,
  subagent_fold: 10,
  subagent_max_depth: 6,
  transcript_debounce_ms: 250,
  transcript_chunk_bytes: 4194304,
};

// Theme key each color defaults to, with an optional alpha suffix (fork theme.rs:120-130).
const COLOR_DERIVATION = {
  index: ["ansi4"],
  index_focused: ["ansi12"],
  tab: ["ansi5"],
  tab_focused: ["ansi13"],
  agent_index: ["ansi5"],
  agent_index_focused: ["ansi13"],
  subagent: ["ansi3", "a6"],
  subagent_focused: ["ansi11"],
  shell: ["ansi6", "a6"],
  shell_focused: ["ansi14"],
  connector: ["dim"],
  review: ["#f5c04a"],
  pr_merged: ["#cba6f7"],
  // Status marks: done a green filled circle-check, idle the same green hollow at 65%.
  done: ["#3fb97f"],
  idle: ["#3fb97f", "a6"],
  // A space's header band (main spaces and worktrees), fading out to the right, and the line under it.
  header: ["#194ca3", "38"],
  header_divider: ["#6594e7", "1a"],
  // The active space's card border; unset: index_focused.
  active_border: [],
  // The focused agent's row; unset: tab_focused at 10%.
  focused_row: [],
  // An agent's title; unset: tab_focused at 85%. Focused; unset: tab_focused (a "fade" row: agent_title).
  agent_title: [],
  agent_title_focused: [],
  // A main space's name, and the active one's; unset: the theme foreground.
  space_title: [],
  space_title_active: [],
  // A worktree space's number, and the active one's; unset: index and index_focused.
  worktree_index: [],
  worktree_index_active: [],
  // A worktree space's name, and the active one's; unset: index_focused at 85% and 100%.
  worktree_title: [],
  worktree_title_active: [],
};
export const COLOR_KEYS = Object.keys(COLOR_DERIVATION);

// Text sizes of the cards style, px at zoom 1.
export const TEXT_SIZES = {
  space: 14.5, // a main space's name, e.g. "dotfiles"
  worktree: 12.5, // a worktree's name
  space_index: 11, // a space's jump number
  branch: 10.5, // the branch and its ahead/behind counts
  notify: 11.5, // the watched-command bell
  pr: 11, // PR tokens
  summary: 10.5, // status counts on a folded card
  agent: 12.5, // an agent's name
  agent_detail: 11.5, // what it's doing
  agent_index: 11, // an agent's number
  activity: 11.5, // a subagent's or shell's description
  activity_mono: 11, // a shell's command, its $ chip and the activity marks
  activity_timing: 10.5, // how long it ran
  activity_kind: 10.5, // a subagent's kind pill
  running: 11.5, // the running count beside an agent
  fold: 11, // "+N more"
  review: 11, // files left in an editor's codediff review
  check: 12, // the done / idle check icon on an agent row, in px
};

function textSizes(raw, warnings) {
  const given = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = { ...TEXT_SIZES };
  for (const [key, v] of Object.entries(given)) {
    if (!(key in TEXT_SIZES)) { warnings.push(`text_sizes.${key}: unknown; expected one of ${Object.keys(TEXT_SIZES).join(", ")}`); continue; }
    if (typeof v === "number" && v >= 6 && v <= 40) out[key] = v;
    else warnings.push(`text_sizes.${key}: expected a number from 6 to 40; using ${TEXT_SIZES[key]}`);
  }
  return out;
}

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const MODIFIERS = new Set(["ctrl", "control", "alt", "option", "cmd", "command", "super", "meta", "hyper"]);

/** Parses a `{}` template: exactly one `{}`, no other braces, no control characters, at most
 *  maxChars characters. Returns `{before, after}` or null. */
export function validateTemplate(str, maxChars) {
  if (typeof str !== "string") return null;
  if ([...str].length > maxChars) return null;
  if (/[\u0000-\u001f\u007f-\u009f]/.test(str)) return null;
  const at = str.indexOf("{}");
  if (at < 0) return null;
  const before = str.slice(0, at);
  const after = str.slice(at + 2);
  if (/[{}]/.test(before) || /[{}]/.test(after)) return null;
  return { before, after };
}

function normalizeStyle(raw) {
  const out = {};
  if (raw && typeof raw === "object") {
    if (typeof raw.fg === "string") out.fg = raw.fg;
    if (typeof raw.bold === "boolean") out.bold = raw.bold;
    if (typeof raw.dim === "boolean") out.dim = raw.dim;
  }
  return out;
}

/** One row spec: string or object -> TokenSpec, or null (with a warning). */
function normalizeToken(raw, allowed, where, warnings) {
  const spec = typeof raw === "string" ? { token: raw } : raw;
  if (!spec || typeof spec !== "object" || typeof spec.token !== "string") {
    warnings.push(`${where}: ignoring invalid token ${JSON.stringify(raw)}`);
    return null;
  }
  const name = spec.token;
  if (!allowed.includes(name) && !(name.startsWith("$") && name.length > 1)) {
    warnings.push(`${where}: unknown token "${name}" ignored`);
    return null;
  }
  const out = { token: name, ...normalizeStyle(spec) };
  if (spec.focused && typeof spec.focused === "object") out.focused = normalizeStyle(spec.focused);
  if (spec.format !== undefined) {
    if (name !== "index") warnings.push(`${where}: "format" only applies to the index token`);
    else if (validateTemplate(spec.format, MAX_INDEX_FORMAT_CHARS)) out.format = spec.format;
    else warnings.push(`${where}: index format ${JSON.stringify(spec.format)} must contain exactly one {} (max ${MAX_INDEX_FORMAT_CHARS} chars); using {}`);
  }
  if (spec.prefix !== undefined) {
    if (name !== "tab_stripped") warnings.push(`${where}: "prefix" only applies to the tab_stripped token`);
    else if (validateTemplate(spec.prefix, MAX_TAB_PREFIX_CHARS)) out.prefix = spec.prefix;
    else warnings.push(`${where}: tab_stripped prefix ${JSON.stringify(spec.prefix)} must contain exactly one {} (max ${MAX_TAB_PREFIX_CHARS} chars); using the built-in rule`);
  }
  return out;
}

/** A flat token list becomes one row. Invalid input falls back to defaults. */
function normalizeRows(raw, defaults, allowed, where, warnings) {
  if (raw === undefined || raw === null) return clone(defaults);
  if (!Array.isArray(raw)) {
    warnings.push(`${where}: expected a list of rows; using defaults`);
    return clone(defaults);
  }
  const rows = raw.some((r) => Array.isArray(r)) ? raw : [raw];
  return rows.map((row, i) => {
    if (!Array.isArray(row)) {
      warnings.push(`${where}[${i}]: expected a token list; row dropped`);
      return [];
    }
    return row.map((t) => normalizeToken(t, allowed, `${where}[${i}]`, warnings)).filter(Boolean);
  }).filter((r) => r.length > 0).map((r) => r);
}

function clone(rows) {
  return rows.map((row) => row.map((t) => (typeof t === "string" ? { token: t } : { ...t })));
}

function int(raw, def, min, name, warnings) {
  if (raw === undefined || raw === null) return def;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < min) {
    warnings.push(`${name}: expected a number >= ${min}; using ${def}`);
    return def;
  }
  return Math.floor(raw);
}

const FADE_RANGES = { reach: [1, 100], start: [0, 100], curve: [0.1, 8], end: [0, 1], edge: [0, 8] };

/** focused_row_fade: an object of FADE_RANGES keys (a bare number is the reach). Out of range
 *  or non-numeric keys warn and keep the default. */
function fadeOpts(raw, def, warnings) {
  if (raw === undefined || raw === null) return { ...def };
  const obj = typeof raw === "number" ? { reach: raw } : raw;
  if (typeof obj !== "object" || Array.isArray(obj)) {
    warnings.push("focused_row_fade: expected an object or a number; using the defaults");
    return { ...def };
  }
  const out = { ...def };
  for (const [k, v] of Object.entries(obj)) {
    const r = FADE_RANGES[k];
    if (!r) { warnings.push(`focused_row_fade.${k}: unknown key`); continue; }
    if (typeof v !== "number" || !Number.isFinite(v) || v < r[0] || v > r[1]) {
      warnings.push(`focused_row_fade.${k}: expected a number from ${r[0]} to ${r[1]}; using ${def[k]}`);
      continue;
    }
    out[k] = v;
  }
  return out;
}

function weight(raw, def, name, warnings) {
  if (raw === undefined || raw === null) return def;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 100 || raw > 900) {
    warnings.push(`${name}: expected a number from 100 to 900; using ${def}`);
    return def;
  }
  return Math.round(raw);
}

function bool(raw, def, name, warnings) {
  if (raw === undefined || raw === null) return def;
  if (typeof raw !== "boolean") {
    warnings.push(`${name}: expected true or false; using ${def}`);
    return def;
  }
  return raw;
}

function oneOf(raw, values, def, name, warnings) {
  if (raw === undefined || raw === null) return def;
  if (!values.includes(raw)) {
    warnings.push(`${name}: expected one of ${values.join(", ")}; using ${def}`);
    return def;
  }
  return raw;
}

function connectors(raw, def, name, warnings) {
  const out = { ...def };
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    warnings.push(`${name}: expected {branch, last, rail}; using defaults`);
    return out;
  }
  for (const k of ["branch", "last", "rail"]) {
    if (raw[k] === undefined) continue;
    if (typeof raw[k] === "string" && raw[k].length > 0) out[k] = raw[k];
    else warnings.push(`${name}.${k}: expected a non-empty string; using "${def[k]}"`);
  }
  return out;
}

function tokenLinkClick(raw, warnings) {
  if (raw === undefined || raw === null) return "click";
  if (typeof raw === "string") {
    const v = raw.trim().toLowerCase();
    if (v === "click" || v === "off") return v;
    const parts = v.split("+").map((p) => p.trim());
    if (parts.length && parts.every((p) => MODIFIERS.has(p))) return parts.join("+");
  }
  warnings.push(`token_link_click: expected click, off or a + separated modifier combination; using click`);
  return "click";
}

function deriveColors(raw, theme, warnings) {
  const given = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const t = theme || {};
  const out = {};
  for (const key of COLOR_KEYS) {
    const own = given[key];
    if (own !== undefined && own !== null) {
      if (typeof own === "string" && HEX.test(own)) { out[key] = own; continue; }
      warnings.push(`colors.${key}: expected #rgb, #rrggbb or #rrggbbaa; using the theme color`);
    }
    const [themeKey, alpha] = COLOR_DERIVATION[key];
    if (!themeKey) { out[key] = null; continue; }
    const base = themeKey.startsWith("#") ? themeKey : t[themeKey];
    out[key] = typeof base !== "string" || !base ? null : alpha && /^#[0-9a-fA-F]{6}$/.test(base) ? base + alpha : base;
  }
  return out;
}

/** raw: the mod's props. Returns the full resolved config and the list of warnings. */
export function resolveProps(raw, theme) {
  const p = raw && typeof raw === "object" ? raw : {};
  const warnings = [];
  const D = DEFAULTS;
  const groupGap = p.group_gap === undefined || p.group_gap === null ? null : int(p.group_gap, null, 0, "group_gap", warnings);
  const cfg = {
    space_rows: normalizeRows(p.space_rows, D.space_rows, SPACE_TOKENS, "space_rows", warnings),
    agent_rows: normalizeRows(p.agent_rows, D.agent_rows, AGENT_TOKENS, "agent_rows", warnings),
    style: oneOf(p.style, ["tree", "cards"], D.style, "style", warnings),
    agent_children: oneOf(p.agent_children, ["off", "collapsed", "expanded"], D.agent_children, "agent_children", warnings),
    show_space_status: bool(p.show_space_status, D.show_space_status, "show_space_status", warnings),
    show_default_branch: bool(p.show_default_branch, D.show_default_branch, "show_default_branch", warnings),
    row_gap: int(p.row_gap, D.row_gap, 0, "row_gap", warnings),
    subspace_row_gap: int(p.subspace_row_gap, D.subspace_row_gap, 0, "subspace_row_gap", warnings),
    row_gap_after_agents_only: bool(p.row_gap_after_agents_only, D.row_gap_after_agents_only, "row_gap_after_agents_only", warnings),
    group_gap: groupGap,
    compact_tree: bool(p.compact_tree, D.compact_tree, "compact_tree", warnings),
    focused_row_style: oneOf(p.focused_row_style, ["fill", "fade"], D.focused_row_style, "focused_row_style", warnings),
    space_weight: weight(p.space_weight, D.space_weight, "space_weight", warnings),
    space_active_weight: weight(p.space_active_weight, D.space_active_weight, "space_active_weight", warnings),
    worktree_weight: weight(p.worktree_weight, D.worktree_weight, "worktree_weight", warnings),
    worktree_active_weight: weight(p.worktree_active_weight, D.worktree_active_weight, "worktree_active_weight", warnings),
    focused_agent_bold: bool(p.focused_agent_bold, D.focused_agent_bold, "focused_agent_bold", warnings),
    focused_row_fade: fadeOpts(p.focused_row_fade, D.focused_row_fade, warnings),
    worktree_spaces: bool(p.worktree_spaces, D.worktree_spaces, "worktree_spaces", warnings),
    tree_worktrees: connectors(p.tree_worktrees, D.tree_worktrees, "tree_worktrees", warnings),
    tree_agents: connectors(p.tree_agents, D.tree_agents, "tree_agents", warnings),
    connector_width: int(p.connector_width, D.connector_width, 1, "connector_width", warnings),
    highlight_from: oneOf(p.highlight_from, ["row", "connector", "after_connector"], D.highlight_from, "highlight_from", warnings),
    status_glyphs: normalizeGlyphMap(p.status_glyphs),
    status_animation_ms: animationMs(p.status_animation_ms),
    glyph_font: typeof p.glyph_font === "string" && p.glyph_font.trim() ? p.glyph_font.trim() : D.glyph_font,
    fork_glyph: typeof p.fork_glyph === "string" ? p.fork_glyph.trim() : D.fork_glyph,
    token_link_click: tokenLinkClick(p.token_link_click, warnings),
    token_link_underline: bool(p.token_link_underline, D.token_link_underline, "token_link_underline", warnings),
    colors: deriveColors(p.colors, theme, warnings),
    text_sizes: textSizes(p.text_sizes, warnings),
    subagent_linger_ms: int(p.subagent_linger_ms, D.subagent_linger_ms, 0, "subagent_linger_ms", warnings),
    subagent_fold: int(p.subagent_fold, D.subagent_fold, 1, "subagent_fold", warnings),
    subagent_max_depth: int(p.subagent_max_depth, D.subagent_max_depth, 1, "subagent_max_depth", warnings),
    transcript_debounce_ms: int(p.transcript_debounce_ms, D.transcript_debounce_ms, 0, "transcript_debounce_ms", warnings),
    transcript_chunk_bytes: int(p.transcript_chunk_bytes, D.transcript_chunk_bytes, 1024, "transcript_chunk_bytes", warnings),
  };
  if (p.status_animation_ms !== undefined && p.status_animation_ms !== null && typeof p.status_animation_ms !== "number") {
    warnings.push(`status_animation_ms: expected a number; using ${cfg.status_animation_ms}`);
  }
  return { cfg, warnings };
}
