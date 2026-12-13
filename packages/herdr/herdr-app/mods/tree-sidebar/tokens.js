// Row token resolution. Pure. Port of fork src/ui/sidebar/tokens.rs.
//
// A resolved row is a list of Segments. Adjacent non-spacer segments are separated by a
// one-space gap segment ({kind:"text", token:"gap", text:" "}); a spacer supplies its own gap.
// `warn` (optional, ctx.warn) receives validation warnings.
import { glyphFor, statusColor } from "./glyphs.js";
import { validateTemplate, MAX_INDEX_FORMAT_CHARS, MAX_TAB_PREFIX_CHARS } from "./props.js";

function isAlnum(c) {
  return /[\p{L}\p{N}]/u.test(c);
}

/** Removes the tab's own 1-based jump number (`1 name`, `1|name`, `[1] name`, `(1) x`, `1. x`) from
 *  the start of label: optional `[`/`(`, exactly the digits of position, the matching close, at
 *  most one symbol, then whitespace. Returns label unchanged unless the prefix matches and text
 *  remains. */
export function stripTabNumber(label, position) {
  if (typeof label !== "string" || !Number.isInteger(position) || position < 0) return label;
  const digits = String(position);
  let rest = label;
  const open = rest[0];
  const close = open === "[" ? "]" : open === "(" ? ")" : null;
  if (close) rest = rest.slice(1);
  if (!rest.startsWith(digits)) return label;
  rest = rest.slice(digits.length);
  if (close) {
    if (!rest.startsWith(close)) return label;
    rest = rest.slice(1);
  }
  const first = [...rest][0];
  if (first !== undefined && !isAlnum(first) && !/\s/u.test(first)) rest = rest.slice(first.length);
  const trimmed = rest.replace(/^\s+/u, "");
  if (trimmed.length === rest.length || trimmed.length === 0) return label;
  return trimmed;
}

/** Removes exactly before + position + after from the start of label, unchanged unless text
 *  remains. template: {before, after}. */
export function stripTabPrefix(label, position, template) {
  if (typeof label !== "string" || !template) return label;
  const full = template.before + String(position) + template.after;
  if (label.startsWith(full) && label.length > full.length) return label.slice(full.length);
  return label;
}

/** Keeps the first spacer and drops a row with nothing but spacers (null). */
export function finishRow(segs) {
  let seen = false;
  const out = segs.filter((s) => {
    if (s.kind !== "spacer") return true;
    if (seen) return false;
    seen = true;
    return true;
  });
  return out.some((s) => s.kind !== "spacer") ? out : null;
}

function gap() {
  return { kind: "text", token: "gap", text: " ", frames: null, color: null, bold: false, dim: false, link: null };
}

function join(segs) {
  const out = [];
  for (const s of segs) {
    const prev = out[out.length - 1];
    if (prev && prev.kind !== "spacer" && s.kind !== "spacer") out.push(gap());
    out.push(s);
  }
  return out;
}

function linkFor(links, name) {
  if (!links) return null;
  if (Array.isArray(links)) {
    const hit = links.find((l) => Array.isArray(l) ? l[0] === name : l && l.token === name);
    return hit ? (Array.isArray(hit) ? hit[1] : hit.url) || null : null;
  }
  return links[name] || null;
}

function seg(kind, token, text, extra) {
  return { kind, token, text, frames: null, color: null, bold: false, dim: false, link: null, ...extra };
}

function style(segment, spec, defaultColor, focused) {
  let color = spec.fg !== undefined ? spec.fg : defaultColor || null;
  let bold = spec.bold === true;
  let dim = spec.dim === true;
  if (focused && spec.focused) {
    if (spec.focused.fg !== undefined) color = spec.focused.fg;
    if (spec.focused.bold !== undefined) bold = spec.focused.bold;
    if (spec.focused.dim !== undefined) dim = spec.focused.dim;
  }
  segment.color = color;
  segment.bold = bold;
  segment.dim = dim;
  return segment;
}

// Any text token links from ctx.links under its own name (`$name` under name).
function withLink(s, name, ctx) {
  if (s.link || s.kind !== "text") return s;
  const link = linkFor(ctx.links, name.startsWith("$") ? name.slice(1) : name);
  return link ? { ...s, link } : s;
}

function normalizeSpec(t) {
  return typeof t === "string" ? { token: t } : t;
}

function statusSegment(spec, ctx) {
  const status = ctx.status || "unknown";
  const g = glyphFor(ctx.glyphs, status);
  const s = seg("status", "status", g.text, { frames: g.frames });
  return style(s, spec, statusColor(ctx.theme, null, status), ctx.focused);
}

function indexText(spec, jump, ctx) {
  let tpl = null;
  if (spec.format !== undefined) {
    tpl = validateTemplate(spec.format, MAX_INDEX_FORMAT_CHARS);
    if (!tpl && ctx.warn) ctx.warn(`index format ${JSON.stringify(spec.format)} must contain exactly one {}; using {}`);
  }
  return tpl ? tpl.before + jump + tpl.after : String(jump);
}

function custom(name, spec, ctx) {
  const text = ctx.labels && ctx.labels[name];
  if (typeof text !== "string" || text === "") return null;
  return style(seg("text", spec.token, text, { link: linkFor(ctx.links, name) }), spec, null, ctx.focused);
}

function unknownToken(name, ctx) {
  if (ctx.warn) ctx.warn(`unknown token "${name}" skipped`);
  return null;
}

function text(spec, value, color, ctx) {
  if (typeof value !== "string" || value === "") return null;
  return style(seg("text", spec.token, value), spec, color, ctx.focused);
}

function colors(ctx) {
  return ctx.colors || {};
}

/** row: TokenSpec[] (strings or objects). ctx = { name, jump, branch, git:{ahead,behind}|null,
 *  status, showStatus, focused, suppressGit, labels, links, glyphs, colors, theme, warn }.
 *  Returns Segment[] (with gap segments) or null for an empty row. */
export function resolveSpaceRow(row, ctx) {
  const segs = [];
  for (const raw of row) {
    const spec = normalizeSpec(raw);
    const name = spec.token;
    let s = null;
    switch (name) {
      case "index":
        if (ctx.jump !== null && ctx.jump !== undefined && ctx.jump !== "") {
          const c = colors(ctx);
          s = style(seg("text", "index", indexText(spec, ctx.jump, ctx)), spec, ctx.focused ? c.index_focused || c.index : c.index, ctx.focused);
        }
        break;
      case "status":
      case "state_icon":
        if (ctx.showStatus !== false) s = statusSegment(spec, ctx);
        break;
      case "state_text":
        if (ctx.showStatus !== false) s = text(spec, ctx.status || "unknown", null, ctx);
        break;
      case "name":
      case "workspace":
        s = text(spec, ctx.name, null, ctx);
        break;
      case "branch":
        // main/master are the usual branch: left out unless ctx.showDefaultBranch.
        if (!ctx.suppressGit && (ctx.showDefaultBranch === true || (ctx.branch !== "main" && ctx.branch !== "master"))) s = text(spec, ctx.branch, null, ctx);
        break;
      case "git_status": {
        const g = ctx.git;
        if (!ctx.suppressGit && g && (g.ahead > 0 || g.behind > 0)) {
          const parts = [];
          if (g.ahead > 0) parts.push("↑" + g.ahead);
          if (g.behind > 0) parts.push("↓" + g.behind);
          s = text(spec, parts.join(" "), null, ctx);
        }
        break;
      }
      case "spacer":
        s = seg("spacer", "spacer", "");
        break;
      default:
        s = name.startsWith("$") ? custom(name.slice(1), spec, ctx) : unknownToken(name, ctx);
    }
    if (s) segs.push(withLink(s, name, ctx));
  }
  const done = finishRow(segs);
  return done ? join(done) : null;
}

/** ctx = { tabName, tabPosition (1-based), agentNumber (the number to display), status, focused,
 *  workspace, title, paneName, app, labels, links, glyphs, colors, theme, warn }. */
export function resolveAgentRow(row, ctx) {
  const segs = [];
  const c = colors(ctx);
  for (const raw of row) {
    const spec = normalizeSpec(raw);
    const name = spec.token;
    let s = null;
    switch (name) {
      case "status":
      case "state_icon":
        s = statusSegment(spec, ctx);
        break;
      case "state_text":
        s = text(spec, ctx.status || "unknown", null, ctx);
        break;
      case "name":
      case "workspace":
        s = text(spec, ctx.workspace, null, ctx);
        break;
      case "tab":
        s = text(spec, ctx.tabName, ctx.focused ? c.tab_focused || c.tab : c.tab, ctx);
        break;
      case "tab_stripped": {
        const label = ctx.tabName;
        if (typeof label !== "string" || label === "") break;
        let stripped = label;
        const hasPos = Number.isInteger(ctx.tabPosition);
        if (spec.prefix !== undefined) {
          const tpl = validateTemplate(spec.prefix, MAX_TAB_PREFIX_CHARS);
          if (tpl) stripped = hasPos ? stripTabPrefix(label, ctx.tabPosition, tpl) : label;
          else {
            if (ctx.warn) ctx.warn(`tab_stripped prefix ${JSON.stringify(spec.prefix)} must contain exactly one {}; using the built-in rule`);
            if (hasPos) stripped = stripTabNumber(label, ctx.tabPosition);
          }
        } else if (hasPos) stripped = stripTabNumber(label, ctx.tabPosition);
        s = text(spec, stripped, ctx.focused ? c.tab_focused || c.tab : c.tab, ctx);
        break;
      }
      case "agent_index":
      case "agent_index_focused": {
        if (name === "agent_index_focused" && !ctx.focused) break;
        if (ctx.agentNumber === null || ctx.agentNumber === undefined) break;
        const def = name === "agent_index_focused" || ctx.focused ? c.agent_index_focused || c.agent_index : c.agent_index;
        s = style(seg("text", name, String(ctx.agentNumber)), spec, def, ctx.focused);
        break;
      }
      case "title":
      case "terminal_title":
        s = text(spec, ctx.title, null, ctx);
        break;
      case "pane":
        s = text(spec, ctx.paneName, null, ctx);
        break;
      case "agent":
        s = text(spec, ctx.app, null, ctx);
        break;
      case "spacer":
        s = seg("spacer", "spacer", "");
        break;
      default:
        s = name.startsWith("$") ? custom(name.slice(1), spec, ctx) : unknownToken(name, ctx);
    }
    if (s) segs.push(withLink(s, name, ctx));
  }
  const done = finishRow(segs);
  return done ? join(done) : null;
}
