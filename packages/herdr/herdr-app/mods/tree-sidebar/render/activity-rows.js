// Subagent rows, `$` shell rows, `+N more` fold rows and the controls (running count,
// history icon, chevron) under an agent row. gpui-kit only; the caller hands over state
// and handlers. Port of the fork's client/shell/space_agents.rs (render_subagent_rows).

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { glyphFor, statusColor } from "../glyphs.js";
import { LINE_H } from "./rows.js";

const MONO = "Menlo";
const LEVEL = 3; // columns from one nesting level's connector to the next
const chars = (s) => [...String(s ?? "")];
const fit = (glyph, width) => {
  const cps = chars(glyph);
  while (cps.length < width) cps.push(" ");
  return cps.slice(0, width).join("");
};
const firstLine = (s) => String(s ?? "").split("\n")[0];

// Prefixes that tell a shell from a monitor apart.
const SHELL_PREFIX = "$ ";
const MONITOR_PREFIX = "~ ";

/**
 * Orders the rows of a flat depth-first list: whether each is the last among its siblings and
 * which ancestor levels still have later siblings (their rail runs through the row).
 */
export function treeShape(rows) {
  const lastFlags = rows.map((r, i) => {
    for (let j = i + 1; j < rows.length; j++) {
      if (rows[j].depth < r.depth) return true;
      if (rows[j].depth === r.depth) return false;
    }
    return true;
  });
  const atLevel = [];
  return rows.map((r, i) => {
    atLevel[r.depth] = lastFlags[i];
    const rails = [];
    for (let l = 0; l < r.depth; l++) rails.push(atLevel[l] === false);
    return { row: r, last: lastFlags[i], rails };
  });
}

/**
 * The part of a list a fold shows: the newest `limit` rows, older ones folded behind `+N more`
 * (or all of them, behind `show fewer`, once expanded). Returns { rows, hidden, fold }.
 */
export function foldList(list, limit, showAll) {
  const fold = list.length > limit;
  const hidden = fold && !showAll ? list.length - limit : 0;
  return { rows: list.slice(hidden), hidden, fold };
}

// Text before a row's content: the agent row's continuation, then the nested levels and the connector.
function prefixText(base, cfg, depth, rails, last) {
  const g = cfg.tree_agents;
  let text = base;
  for (let l = 0; l < depth; l++) text += (rails[l] ? fit(g.rail, 1) : " ") + "  ";
  return text + fit(last ? g.last : g.branch, 2) + " ";
}

// What the agent row's own connector column draws on the lines below it.
function agentBase(row) {
  const c = row.connector;
  const rails = c.rails.map((r) => (r ? c.railGlyph : c.blank)).join("");
  return rails + (c.lastAgent ? c.blank : c.agentRail);
}

function stateIcon(theme, cfg, state, failed) {
  if (failed) return { text: "✗", frames: null, color: theme.ansi1 || theme.blocked };
  if (state === "interrupted") return { text: "!", frames: null, color: theme.ansi3 || theme.blocked };
  const status = state === "running" ? "working" : "done";
  const g = glyphFor(cfg.status_glyphs, status);
  return { text: g.text, frames: g.frames, color: statusColor(theme, cfg.colors, status) };
}

/**
 * One line, as the two halves treeRow puts in the agent row's columns: `before` (the dim part of
 * the connector) and `body` (rest of the connector, icon, text, timing), which sits inside the
 * agent row's one highlight block. A click on it focuses the parent pane.
 * line = { id, prefix, icon, primary, secondary, timing, color, tooltip }
 */
function line(ctx, l) {
  const { theme, cfg, col, focus } = ctx;
  const cells = chars(l.prefix);
  const at = Math.min(col, cells.length);
  const conn = (text) => div().flex_none().font_family(MONO).whitespace_nowrap().text_color(cfg.colors.connector || theme.dim).child(text);
  const icon = div().flex_none().w(12).flex().justify_center().font_family(cfg.glyph_font).text_color(l.icon.color);
  if (l.icon.frames && l.icon.frames.length > 1) icon.frames(l.icon.frames, cfg.status_animation_ms);
  else icon.child(l.icon.text);
  const color = l.color || theme.dim;
  const body = h_flex().id(l.id).h(LINE_H).items_center().min_w(0).overflow_hidden()
    .child(conn(cells.slice(at).join("")))
    .child(icon)
    .child(div().w(5).flex_none())
    .child(div().flex_initial().min_w(0).truncate().text_color(color).child(l.primary));
  if (l.secondary) body.child(div().w(5).flex_none()).child(div().flex_initial().min_w(0).truncate().text_color(color).opacity(0.6).child(l.secondary));
  body.child(div().flex_1().min_w(0));
  if (l.timing) body.child(div().flex_none().ml(6).text_color(color).opacity(0.6).child(l.timing));
  if (l.tooltip) body.tooltip(l.tooltip);
  if (focus) body.cursor_pointer().on_click((e, cx) => { cx.stop_propagation(); focus(e, cx); });
  return { before: h_flex().flex_none().h(LINE_H).items_center().child(conn(cells.slice(0, at).join(""))), body };
}

// The `+N more` / `show fewer` line that leads a list.
function foldLine(ctx, id, base, last, label, onClick) {
  const { theme, cfg, col } = ctx;
  const text = prefixText(base, cfg, 0, [], last);
  const cells = chars(text);
  const at = Math.min(col, cells.length);
  const conn = (t) => div().flex_none().font_family(MONO).whitespace_nowrap().text_color(cfg.colors.connector || theme.dim).child(t);
  const stop = (_e, cx) => cx.stop_propagation();
  const body = h_flex().id(id).h(LINE_H).items_center().min_w(0)
    .child(conn(cells.slice(at).join("")))
    .child(div().id(`${id}-label`).flex_none().px(3).h(LINE_H - 4).flex().items_center().rounded(4).text_color(theme.dim)
      .cursor_pointer().hover((s) => s.bg(theme.hover).text_color(theme.foreground))
      .on_mouse_down("left", stop).on_mouse_up("left", stop)
      .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); }).child(label))
    .child(div().flex_1().min_w(0));
  return { before: h_flex().flex_none().h(LINE_H).items_center().child(conn(cells.slice(0, at).join(""))), body };
}

// The running count, history icon and chevron: real elements at the end of the agent row's first line.
function controls(ctx, model) {
  const { theme, cfg, actions, address } = ctx;
  const stop = (_e, cx) => cx.stop_propagation();
  const btn = (id, tip, onClick) => div().id(id).flex_none().px(3).h(LINE_H - 4).flex().items_center().rounded(4)
    .cursor_pointer().hover((s) => s.bg(theme.hover)).tooltip(tip)
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); });
  const out = [];
  if (model.running > 0) {
    out.push(btn(`${ctx.idPrefix}-count`, "Show or hide subagents", () => actions.toggleExpanded(address))
      .text_color(statusColor(theme, cfg.colors, "working")).child(String(model.running)));
  }
  out.push(btn(`${ctx.idPrefix}-history`, model.history ? "Show current subagents" : "Show subagent history", () => actions.toggleHistory(address))
    .text_color(model.history ? theme.accent : theme.dim).when(model.history, (el) => el.font_bold()).child("↺"));
  out.push(btn(`${ctx.idPrefix}-chevron`, model.expanded ? "Hide subagents" : "Show subagents", () => actions.toggleExpanded(address))
    .text_color(theme.dim).child(svg(`mods/workspace-chrome/chevron-${model.expanded ? "down" : "right"}.svg`).size(11).flex_none()));
  return out;
}

/**
 * activityRows({ row, agent, theme, cfg, snapshot, view, actions, focus, mark }) -> { trailing, extra }
 *  - trailing: the count, history and chevron buttons for the end of the agent row's first line
 *  - extra: [{ before, body }] lines for treeRow to add under the agent's own, inside its highlight block
 *  - row: the agent's flattenRows row; agent: its AgentNode
 *  - snapshot: activity.snapshot(address) (undefined when untracked)
 *  - view: { expanded, history, showAllSubagents, showAllShells } for this agent
 *  - actions: { toggleExpanded(address), toggleHistory(address), toggleShowAll(kind, address) }
 *  - focus(e, cx): a click on a row focuses the parent pane
 *  - mark(): called when a row that changes with the clock (running, or lingering) is drawn
 * Both are empty for an agent without anything to show.
 */
export function activityRows({ row, agent, theme, cfg, snapshot, view, actions, focus, mark }) {
  const none = { trailing: [], extra: [] };
  if (!snapshot || !row || row.kind !== "agent") return none;
  const { current, history, shells, historyShells } = snapshot;
  if (!current.length && !history.length && !shells.length && !historyShells.length) return none;
  const v = view || {};
  const expanded = v.expanded !== false;
  const inHistory = v.history === true;
  const subs = inHistory ? history : current;
  const shellList = inHistory ? historyShells : shells;
  const limit = cfg.subagent_fold || 10;
  const focused = row.focused;
  const ctx = {
    theme, cfg, focused, focus, actions, address: agent.address, idPrefix: `activity-${agent.address}`,
    col: Math.min(row.highlightCol, chars(row.connector.prefix).length),
  };
  const extra = [];
  const running = current.filter((r) => r.state === "running").length + shells.filter((r) => r.state === "running").length;
  const trailing = controls(ctx, { running, history: inHistory, expanded });
  if (!expanded) return { trailing, extra };

  const base = agentBase(row);
  const subColor = (focused ? cfg.colors.subagent_focused : cfg.colors.subagent) || theme.dim;
  const shellColor = (focused ? cfg.colors.shell_focused : cfg.colors.shell) || subColor;
  const shellsFollow = shellList.length > 0;
  const rowsOf = (list, kind) => (kind === "sub" ? v.showAllSubagents : v.showAllShells) ? foldList(list, limit, true) : foldList(list, limit, false);

  const sf = rowsOf(subs, "sub");
  if (sf.fold) {
    const label = sf.hidden > 0 ? `+${sf.hidden} more` : "show fewer";
    extra.push(foldLine(ctx, `${ctx.idPrefix}-fold`, base, sf.rows.length === 0 && !shellsFollow, label, () => actions.toggleShowAll("subagents", agent.address)));
  }
  let drawnLive = false;
  treeShape(sf.rows).forEach(({ row: r, last, rails }, i) => {
    const isLast = last && !(shellsFollow && r.depth === 0);
    const rl = shellsFollow && r.depth > 0 ? rails.map((x, k) => (k === 0 ? true : x)) : rails;
    const primary = r.description ? firstLine(r.description) : r.kind;
    const live = !inHistory;
    if (live) drawnLive = true;
    extra.push(line(ctx, {
      id: `${ctx.idPrefix}-sub-${r.id}-${i}`,
      prefix: prefixText(base, cfg, r.depth, rl, isLast),
      icon: stateIcon(theme, cfg, r.state, false),
      primary,
      secondary: r.description && r.kind !== "general-purpose" ? r.kind : "",
      timing: r.timing,
      color: subColor,
      tooltip: r.description ? `${r.kind}: ${firstLine(r.description)}` : r.kind,
    }));
  });

  const hf = rowsOf(shellList, "shell");
  if (hf.fold) {
    const label = hf.hidden > 0 ? `+${hf.hidden} more` : "show fewer";
    extra.push(foldLine(ctx, `${ctx.idPrefix}-shellfold`, base, hf.rows.length === 0, label, () => actions.toggleShowAll("shells", agent.address)));
  }
  hf.rows.forEach((s, i) => {
    const text = s.description ? firstLine(s.description) : firstLine(s.command);
    const failed = s.state === "failed" || s.state === "killed";
    if (!inHistory) drawnLive = true;
    extra.push(line(ctx, {
      id: `${ctx.idPrefix}-shell-${s.id}-${i}`,
      prefix: prefixText(base, cfg, 0, [], i === hf.rows.length - 1),
      icon: stateIcon(theme, cfg, s.state === "running" ? "running" : s.state === "interrupted" ? "interrupted" : "done", failed),
      primary: (s.kind === "monitor" ? MONITOR_PREFIX : SHELL_PREFIX) + text,
      secondary: "",
      timing: s.timing,
      color: shellColor,
      tooltip: `${s.kind === "monitor" ? "monitor" : "shell"}: ${firstLine(s.command)}`,
    }));
  });
  if (drawnLive && mark) mark();
  return { trailing, extra };
}
