// The "cards" style: one card per space (its worktrees' cards hang below it on drawn elbows), a
// colored tile, the branch and PR tokens on one header line, agents as one-line rows with live
// status marks; a blocked agent makes its card glow pink. Numbers are plain;
// the rest lives in tooltips. gpui-kit only; main.js hands over the tree, state and handlers.

import { div, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { statusColor, forkOf } from "../glyphs.js";
import { alpha, agentText, age, nestCards } from "../cards-model.js";
import { statusSummary, reviewProgress } from "../agent-model/status.js";
import { prSectionColor } from "../pr-tokens.js";
import { prTokens } from "../agent-model/pull-requests.js";
import { NOTIFY_GLYPH, NOTIFY_COLOR } from "../notify-mark.js";
import { foldList, treeShape } from "./activity-rows.js";
import { SAND, SAND_MS, DOTS, DOTS_MS, staggered } from "../motion.js";
import { peekCard } from "./peek-card.js";
import { spacePeek } from "./space-card.js";
import { moreCard } from "./more-card.js";
import { prCard } from "../pr-card.js";
import { statusMark as sharedStatusMark } from "../status-mark.js";
import { DIM } from "../easymotion.js";

const MONO = "Nerdwand Mono";
const ICONS = "mods/workspace-chrome";
const OWN = "mods/tree-sidebar/icons";
/** Running counts: subagents (nf-md-robot) and background shells (nf-seti-shell). */
const ROBOT = "\u{F06A9}";
const SHELL = "\u{E691}";
const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
/** A layer filling its (relative) parent with a gradient. */
const gradient = (from, to, angle = 90) =>
  window.paint_path(RECT(), Background.linear_gradient(angle, Background.stop(from, 0), Background.stop(to, 100)))
    .absolute().top(0).left(0).size_full();

/** Layers filling their (relative) parent with `color` fading out to the right: strips of
 *  falling alpha, since a gradient painted on a path draws flat at this size. */
const FADE_STEPS = 32;
/** `color` fading out to the right, drawn as FADE_STEPS strips (a painted gradient draws flat).
 *  Solid up to `start` percent of the width, then falling along `(1 - k) ^ curve` to `end` (a
 *  fraction of the color's alpha) at `reach` percent, and `end` from there on. */
export function fadeRight(color, { reach = 100, start = 0, curve = 1, end = 0, corner = 0 } = {}) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color);
  const a = m && m[2] ? parseInt(m[2], 16) / 255 : 1;
  const strip = (l, r, f) => div().absolute().top(0).bottom(0).left(`${l}%`).right(`${100 - r}%`).bg(alpha(color, a * f));
  const from = Math.min(start, reach), span = reach - from;
  const out = [];
  if (from > 0) out.push(strip(0, from, 1));
  for (let i = 0; i < FADE_STEPS && span > 0; i++) {
    const k = (i + 0.5) / FADE_STEPS;
    out.push(strip(from + (i * span) / FADE_STEPS, from + ((i + 1) * span) / FADE_STEPS, end + (1 - end) * Math.pow(1 - k, curve)));
  }
  if (reach < 100 && end > 0) out.push(strip(reach, 100, end));
  // `corner`: the bottom corners' radius, for a fill on a card's last row (the card's
  // overflow_hidden clips square).
  if (corner > 0 && out.length) {
    out[0] = out[0].rounded_bl(corner);
    out[out.length - 1] = out[out.length - 1].rounded_br(corner);
  }
  return out;
}

export const stop = (_e, cx) => cx.stop_propagation();
const firstLine = (s) => String(s ?? "").split("\n")[0];

/** The status mark of an agent (status-mark.js, shared with the PR hover card of pull-requests).
 *  `key` staggers the sand so working rows do not move in step. */
export function statusMark(t, cfg, status, size = 12, key = null, check = size + 1) {
  return sharedStatusMark({ status, color: statusColor(t, cfg.colors, status) || t.dim, dim: t.dim, alpha, size, key, check });
}

/** A soft pill: text on its color at low alpha. */
export function pill(color, text, size, mono = false) {
  const el = div().flex_none().h(17).px(6).flex().items_center().rounded(9).bg(alpha(color, 0.16))
    .text_size(size).text_color(color).child(text);
  return mono ? el.font_family(MONO) : el;
}

// ---- activity (subagents and background shells)

function activityIcon(t, color, state, failed, size, key = null) {
  if (failed) return div().flex_none().w(12).text_size(size).text_color(t.blocked).child("✕");
  if (state === "interrupted") return div().flex_none().w(12).text_size(size).text_color(t.working).child("!");
  if (state === "running" && key != null) return h_flex().flex_none().w(12).justify_center()
    .child(div().font_family(MONO).text_size(size + 1).text_color(color).frames(staggered(DOTS, key), DOTS_MS));
  if (state === "running") return h_flex().flex_none().w(12).justify_center().child(svg(`${ICONS}/spinner.svg`).size(10).text_color(color).spin(1100));
  return h_flex().flex_none().w(12).justify_center().child(svg(`${ICONS}/check.svg`).size(10).text_color(alpha(color, 0.7)));
}

function activityLine(t, sz, id, { icon, chip, text, tag, mono, timing, color, tooltip, depth, focus, live }) {
  const row = h_flex().id(id).h(20).gap(6).items_center().min_w(0).pl(depth * 12).rounded(5)
    .cursor_pointer().hover((s) => s.bg(alpha(t.foreground, 0.05)))
    .on_click((e, cx) => { cx.stop_propagation(); focus(e, cx); })
    .child(icon);
  if (chip) row.child(chip);
  row.child(div().when(Boolean(tag), (el) => el.flex_initial()).when(!tag, (el) => el.flex_1()).min_w(0).truncate().text_size(sz.activity).text_color(live ? alpha(color, 0.95) : alpha(color, 0.6))
    .when(Boolean(mono), (el) => el.font_family(MONO).text_size(sz.activity_mono)).child(text));
  // The subagent's kind sits after its description, the timing still at the right edge.
  if (tag) row.child(tag).child(div().flex_1());
  if (timing) row.child(div().flex_none().text_size(sz.activity_timing).font_family(MONO).text_color(t.dim).child(timing));
  if (tooltip) row.tooltip(tooltip);
  return row;
}

function foldButton(t, size, id, label, onClick) {
  return div().id(id).h(20).px(6).flex().items_center().rounded(5).text_size(size).text_color(t.dim)
    .cursor_pointer().hover((s) => s.bg(alpha(t.foreground, 0.06)).text_color(t.foreground))
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); }).child(label);
}

/**
 * The agent's subagent and shell block, or null. Returns { block, controls, live }.
 * snapshot: activity.snapshot(address); view/actions as activityRows takes them.
 */
export function cardActivity(t, cfg, a, snapshot, view, actions, focus) {
  if (!snapshot) return null;
  const { current, history, shells, historyShells } = snapshot;
  if (!current.length && !history.length && !shells.length && !historyShells.length) return null;
  const expanded = view.expanded !== false;
  const inHistory = view.history === true;
  const subs = inHistory ? history : current;
  const shellList = inHistory ? historyShells : shells;
  const runningSubs = current.filter((r) => r.state === "running").length;
  const runningShells = shells.filter((r) => r.state === "running").length;
  const running = runningSubs + runningShells;
  const subColor = (a.focused ? cfg.colors.subagent_focused : cfg.colors.subagent) || t.muted;
  const shellColor = (a.focused ? cfg.colors.shell_focused : cfg.colors.shell) || subColor;
  const id = `cards-act-${a.address}`;
  const sz = cfg.text_sizes;

  const controls = h_flex().flex_none().gap(2).items_center()
    .when(running > 0, (el) => el.child(div().id(`${id}-count`).flex_none().on_mouse_down("left", stop).on_mouse_up("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); actions.toggleExpanded(a.address); })
      .tooltip(expanded ? "Hide subagents and shells" : "Show subagents and shells")
      .child(h_flex().px(3).gap(8).items_center().text_size(sz.running)
        .when(runningSubs > 0, (c) => c.child(h_flex().items_center().text_color(cfg.colors.subagent_focused || t.working)
          .tooltip(`${runningSubs} subagent${runningSubs === 1 ? "" : "s"} running`)
          .child(div().font_family(cfg.glyph_font).mr(4).child(ROBOT)).child(div().font_family(MONO).child(String(runningSubs)))))
        .when(runningShells > 0, (c) => c.child(h_flex().items_center().text_color(cfg.colors.shell_focused || t.working)
          .tooltip(`${runningShells} shell${runningShells === 1 ? "" : "s"} running`)
          .child(div().font_family(cfg.glyph_font).child(SHELL)).child(div().font_family(MONO).child(String(runningShells))))))))
    .child(div().id(`${id}-history`).flex_none().size(18).flex().items_center().justify_center().rounded(5)
      .cursor_pointer().hover((s) => s.bg(alpha(t.foreground, 0.08)))
      .tooltip(inHistory ? "Show current subagents" : "Show subagent history")
      .on_mouse_down("left", stop).on_mouse_up("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); actions.toggleHistory(a.address); })
      .child(svg(`${ICONS}/clock.svg`).size(11).text_color(inHistory ? t.accent : t.dim)))
    .child(div().id(`${id}-chevron`).flex_none().size(18).flex().items_center().justify_center().rounded(5)
      .cursor_pointer().hover((s) => s.bg(alpha(t.foreground, 0.08)))
      .on_mouse_down("left", stop).on_mouse_up("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); actions.toggleExpanded(a.address); })
      .child(svg(`${ICONS}/chevron-${expanded ? "down" : "right"}.svg`).size(11).text_color(t.dim)));
  if (!expanded) return { block: null, controls, live: false };

  const limit = cfg.subagent_fold || 10;
  const lines = [];
  let live = false;
  const sf = foldList(subs, limit, view.showAllSubagents);
  if (sf.fold) lines.push(foldButton(t, sz.fold, `${id}-fold`, sf.hidden > 0 ? `+${sf.hidden} more` : "show fewer", () => actions.toggleShowAll("subagents", a.address)));
  treeShape(sf.rows).forEach(({ row: r }, i) => {
    if (!inHistory) live = true;
    const text = r.description ? firstLine(r.description) : r.kind;
    lines.push(activityLine(t, sz, `${id}-sub-${r.id}-${i}`, {
      icon: activityIcon(t, subColor, r.state, false, sz.activity_mono, `${a.address}:${r.id}`),
      tag: r.description && r.kind !== "general-purpose" ? pill(subColor, r.kind, sz.activity_kind) : null,
      text, timing: r.timing, color: subColor, depth: r.depth, focus, live: r.state === "running",
      tooltip: r.description ? `${r.kind}: ${firstLine(r.description)}` : r.kind,
    }));
  });
  const hf = foldList(shellList, limit, view.showAllShells);
  if (hf.fold) lines.push(foldButton(t, sz.fold, `${id}-shellfold`, hf.hidden > 0 ? `+${hf.hidden} more` : "show fewer", () => actions.toggleShowAll("shells", a.address)));
  hf.rows.forEach((s, i) => {
    if (!inHistory) live = true;
    const failed = s.state === "failed" || s.state === "killed";
    const state = s.state === "running" ? "running" : s.state === "interrupted" ? "interrupted" : "done";
    lines.push(activityLine(t, sz, `${id}-shell-${s.id}-${i}`, {
      icon: activityIcon(t, shellColor, state, failed, sz.activity_mono),
      chip: div().flex_none().font_family(MONO).text_size(sz.activity_mono).font_bold().text_color(shellColor).child(s.kind === "monitor" ? "~" : "$"),
      text: s.description ? firstLine(s.description) : firstLine(s.command), mono: !s.description,
      timing: s.timing, color: shellColor, depth: 0, focus, live: s.state === "running",
      tooltip: `${s.kind === "monitor" ? "monitor" : "shell"}: ${firstLine(s.command)}`,
    }));
  });
  if (!lines.length) return { block: null, controls, live };
  const block = v_flex().ml(22).pl(8).border_l(1).border_color(cfg.colors.connector || alpha(subColor, 0.25)).gap(0).children(lines);
  return { block, controls, live };
}

// ---- pieces

/** A number (jump or agent number) in a fixed column at a row's left. */
const number = (color, text, size, bold = false) => div().flex_none().w(10).text_size(size).font_family(MONO)
  .when(bold, (el) => el.font_bold()).text_color(color).child(String(text));

/** An agent's number: bold in the focus color when focused. */
/** An agent's title color: `agent_title`, or `agent_title_focused` when focused (unset: the focus
 *  color with a "fill" row, the unfocused color with a "fade" row). */
function titleColor(cfg, a, focusColor) {
  const plain = cfg.colors.agent_title || alpha(focusColor, 0.85);
  if (!a.focused) return plain;
  return cfg.colors.agent_title_focused || (cfg.focused_row_style === "fade" ? plain : focusColor);
}

const agentNumber = (cfg, a, n, focusColor) =>
  number(a.focused ? cfg.colors.agent_index_focused || focusColor : cfg.colors.agent_index || alpha(focusColor, 0.6), n ?? "", cfg.text_sizes.agent_index, a.focused);

export function chevron(t, id, open, onClick) {
  return div().id(id).flex_none().size(16).flex().items_center().justify_center().rounded(4)
    .cursor_pointer().hover((s) => s.bg(alpha(t.foreground, 0.08)))
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); })
    .child(svg(`${ICONS}/chevron-${open ? "down" : "right"}.svg`).size(10).text_color(t.dim));
}

// ---- agents

/** Files viewed of all (`5/8`) in the `review` color, a check when done. */
function reviewCount(t, cfg, { left, total }) {
  const done = left === 0;
  return div().flex_none().text_size(cfg.text_sizes.review).text_color(done ? t.idle : cfg.colors.review || "#f5c04a")
    .when(done, (el) => el.font_family(cfg.glyph_font).child("\uf42e"))
    .when(!done, (el) => el.font_family(MONO).font_weight(300).child(`${total - left}/${total}`));
}

/** A codediff review open in a terminal that is no agent: a numbered row like an agent's, a pull request
 *  icon where the status mark goes. */
function reviewRow(t, cfg, a, ctx, corner = 0) {
  const r = reviewProgress(a.labels) ?? { left: 0, total: 0 };
  const n = ctx.numbers.get(a.address) ?? null;
  const focusColor = cfg.colors.tab_focused || t.accent;
  const iconColor = cfg.colors.review || "#f5c04a";
  const tip = r.left === 0 ? `${a.paneName}: review done, all ${r.total} files viewed` : `${a.paneName}: ${r.left} of ${r.total} files left to review`;
  const head = h_flex().h(22).gap(7).items_center().min_w(0)
    .child(ctx.em?.keycap(`agent:${a.address}`, `em-agent-${rowKey(a)}`) ?? agentNumber(cfg, a, n, focusColor))
    .child(div().flex_none().w(11).flex().justify_center().text_size(12).font_family(cfg.glyph_font).text_color(iconColor).child("\uea64"))
    .child(div().flex_initial().min_w(0).truncate().text_size(cfg.text_sizes.agent)
      .text_color(titleColor(cfg, a, focusColor)).when(a.focused && cfg.focused_agent_bold, (el) => el.font_bold()).child(a.paneName))
    .child(div().flex_1())
    .child(reviewCount(t, cfg, r));
  return v_flex().id(`cards-agent-${rowKey(a)}`).relative().pl(6).pr(10).min_w(0).cursor_pointer()
    .tooltip(tip)
    .when(!a.focused, (el) => el.hover((s) => s.bg(alpha(t.foreground, 0.045))))
    .on_click(() => ctx.focusAgent(a.address))
    .on_mouse_down("right", (_e, cx) => ctx.agentMenu(a, cx))
    // A press may start dragging its tab onto another space's card (main.js pressAgent).
    .on_mouse_down("left", (_e, cx) => ctx.pressAgent?.(a, cx))
    .when(!a.ghost && ctx.draggedTab != null && ctx.draggedTab === a.tab, (el) => el.opacity(0.45))
    .child(focusFill(a, cfg.colors.focused_row || alpha(focusColor, 0.1), cfg.focused_row_style === "fade", cfg.focused_row_fade, corner))
    .child(head);
}

/** An agent row's element id part: a dragged tab's rows arriving in another card get their own,
 *  since the same agent's leaving rows are still drawn in its card, and elements sharing an id
 *  share their transitions (the arriving row's outline faded with the leaving one's). */
const rowKey = (a) => (a.ghost === "in" ? `in-${a.address}` : a.address);

/** Focus fades in and out rather than jumping: the focused agent's fill, and the active space's
 *  border (spaceCard). */
export const FADE = { duration: 180, easing: "ease-out" };

/** An agent row's focus fill: always drawn, faded to 0 when not focused. First in the row, so it
 *  paints under the row's content. */
const focusFill = (a, color, fade = false, opts = {}, corner = 0) => div().id(`cards-agent-focus-${rowKey(a)}`).absolute().top(0).left(0).right(0).bottom(0)
  .when(!fade, (el) => el.bg(color).rounded_bl(corner).rounded_br(corner)).when(fade, (el) => el.children(fadeRight(color, { ...opts, corner })))
  .when(fade && opts.edge > 0, (el) => el.child(div().absolute().top(0).bottom(0).left(0).w(opts.edge).rounded_bl(corner).bg(alpha(color, 1))))
  .opacity(a.focused ? 1 : 0).transition("opacity", FADE);

/** A dragged tab's agent row on its way (main.js ghost()): arriving in the card it is dragged
 *  over (opening, outlined as the dragged tab), or leaving its own (closing). Both
 *  start at the other end and transition there once armed, a frame later. */
const GHOST = { duration: 200, easing: "ease-out" };
function ghostRow(t, ctx, a, row) {
  if (!a.ghost || !ctx.ghost) return row;
  const g = ctx.ghost;
  const open = a.ghost === "in" ? g.armed : !g.armed;
  // Arriving rows are drawn in full: the dragged tab's outline (agentRow, ctx.liftedTab) marks them.
  return div().id(`cards-ghost-${a.ghost}-${a.address}`).relative().flex_none().overflow_hidden()
    .h(open ? g.height(a.address) : 0).opacity(open ? 1 : 0)
    .transition("height", GHOST).transition("opacity", GHOST)
    .child(row);
}

/** corner: the card's inner bottom radius on its last row (the focus fill rounds to it), else 0. */
function agentRow(t, cfg, a, ctx, space, corner = 0) {
  if (a.review) return reviewRow(t, cfg, a, ctx, corner);
  const program = ctx.programOf(a.address);
  const { name, detail, programName } = agentText(a, program);
  const n = ctx.numbers.get(a.address) ?? null;
  const color = statusColor(t, cfg.colors, a.status) || t.dim;
  const focusColor = cfg.colors.tab_focused || t.accent;
  const since = age(a.since, ctx.now);
  const act = ctx.activityOf(a);
  const review = reviewProgress(a.labels);
  // Its own checkout on another branch than the space's: that branch's PR, at the row's right.
  const own = ctx.agentPrOf?.(a, space) ?? null;
  const tip = [name, detail, `${programName} · ${a.status ?? "unknown"}${since ? ` · ${since}` : ""}`, own && `branch ${own.branch}`].filter(Boolean).join("\n");

  const head = h_flex().h(22).gap(7).items_center().min_w(0)
    // Easymotion: its keycap takes the number's place while a motion is active.
    .child(ctx.em?.keycap(`agent:${a.address}`, `em-agent-${rowKey(a)}`) ?? agentNumber(cfg, a, n, focusColor))
    .child(statusMark(t, cfg, a.status, 11, a.address, cfg.text_sizes.check))
    .child(div().flex_initial().min_w(0).truncate().text_size(cfg.text_sizes.agent)
      .text_color(titleColor(cfg, a, focusColor)).when(a.focused && cfg.focused_agent_bold, (el) => el.font_bold()).child(name))
    .when(Boolean(cfg.fork_glyph) && forkOf(a.labels) != null, (el) => el.child(div().flex_none().font_family(cfg.glyph_font).text_size(11).text_color(t.dim).child(cfg.fork_glyph)))
    .when(Boolean(detail), (el) => el.child(div().flex_initial().min_w(0).truncate().text_size(cfg.text_sizes.agent_detail).text_color(t.dim).child(detail)))
    .child(div().flex_1())
    .when(Boolean(review), (el) => el.child(reviewCount(t, cfg, review)))
    .when(Boolean(own?.pr), (el) => el.child(h_flex().flex_none().gap(6).items_center().children(prBits(t, cfg, own.pr, `cards-agent-${rowKey(a)}-`, ctx))))
    .when(Boolean(act?.controls), (el) => el.child(act.controls));

  const row = v_flex().id(`cards-agent-${rowKey(a)}`).relative().pl(6).pr(10).min_w(0).cursor_pointer()
    // The hover card (ctx.peek, render/peek-card.js) replaces the plain tooltip.
    .when(!ctx.peek, (el) => el.tooltip(tip))
    .when(!a.focused && a.status === "blocked", (el) => el.bg(alpha(color, 0.08)))
    .when(!a.focused, (el) => el.hover((s) => s.bg(alpha(t.foreground, 0.045))))
    .on_click(() => ctx.focusAgent(a.address))
    .on_mouse_down("right", (_e, cx) => ctx.agentMenu(a, cx))
    // A press may start dragging its tab onto another space's card (main.js pressAgent).
    .on_mouse_down("left", (_e, cx) => ctx.pressAgent?.(a, cx))
    // Dragged over, its tab's place among the space's tabs (main.js hoverAgent): the rows reorder.
    .on_mouse_move((e, cx) => ctx.moveAgent?.(a, e, cx))
    .when(!a.ghost && ctx.draggedTab != null && ctx.draggedTab === a.tab, (el) => el.opacity(0.45))
    .when(Boolean(ctx.em?.dim(`agent:${a.address}`)), (el) => el.opacity(DIM))
    // Its tab being reordered: the row drawn lifted while it slides between the others.
    .child(focusFill(a, cfg.colors.focused_row || alpha(focusColor, 0.1), cfg.focused_row_style === "fade", cfg.focused_row_fade, corner))
    // Its tab being reordered: the row outlined in the accent (and faintly filled) while it slides
    // between the others; the outline fades in and out.
    .child(div().id(`cards-agent-lift-${rowKey(a)}`).absolute().top(0).left(2).right(2).bottom(0).rounded(5)
      .border_1().border_color(t.accent).bg(alpha(t.accent, 0.08))
      .opacity(a.ghost !== "out" && ctx.liftedTab != null && ctx.liftedTab === a.tab ? 1 : 0).transition("opacity", FADE))
    .child(head);
  if (act?.block) row.child(act.block);
  return row;
}

/** An agent row with its hover card (ctx.peek: main.js), not for a review row or a ghost. Outside
 *  the slide, so Flip's styles land on the row itself. */
function withPeek(t, cfg, a, ctx, row) {
  if (!ctx.peek || a.review || a.ghost) return row;
  const program = ctx.programOf(a.address);
  return peekCard(t, cfg, a, row, {
    now: ctx.now,
    open: ctx.peek.isOpen(a),
    hover: (part, hovered, cx) => ctx.peek.hover(a, part, hovered, cx),
    info: () => ({ name: agentText(a, program).name, ...ctx.peek.of(a), toggle: (cx) => ctx.peek.toggle(a, cx) }),
  });
}

// ---- spaces

/** The PR card's palette (pull-requests COLOR_KEYS): the PR section's colors, else the tones. */
function prPalette(t, cfg, tone) {
  const fallback = { id: t.dim, ci_pass: tone.pass, ci_fail: t.blocked, ci_run: t.ansi11 || t.working, human_threads: t.ansi3 || t.working, bot_threads: t.ansi3 || t.working, conflict: t.blocked, merged: tone.merged, queued: tone.accent };
  const c = {};
  for (const [key, color] of Object.entries(fallback)) c[key] = (cfg.prColors && prSectionColor(cfg.prColors, key, t)) || color;
  return c;
}

/** The agents (else the space) working on `pr`'s branch, as the PR card's linked rows. */
function prLinked(t, cfg, pr, p) {
  const entry = p.branches?.[pr.branch];
  if (!entry) return [];
  const spaceName = (id) => p.spaces.find((s) => s.id === id)?.name ?? null;
  const terms = new Map((p.terminals ?? []).map((x) => [x.address, x]));
  const rows = entry.agents.map((address) => p.agents.find((a) => a.address === address)).filter(Boolean).map((a) => ({
    label: agentText(a, terms.get(a.address)?.program ?? null).name,
    sub: spaceName(a.space),
    status: statusColor(t, cfg.colors, a.status),
    mark: statusMark(t, cfg, a.status, 11, `pr-card-${a.address}`, cfg.text_sizes.check),
    onClick: (cx) => p.focusAgent(a.address, cx),
  }));
  if (rows.length) return rows;
  return entry.spaces.map((id) => p.spaces.find((s) => s.id === id)).filter(Boolean).map((s) => ({
    label: s.name, sub: null, status: null, onClick: (cx) => p.focusSpace(s.id, cx),
  }));
}

/** `idPrefix`: one PR can show on several rows (a space and its agents), each with its own ids.
 *  With ctx.prPeek, the `#N` token carries the PR's hover card and loses its tooltip. */
function prBits(t, cfg, pr, idPrefix = "", ctx = null) {
  const tone = { blocked: t.blocked, pass: t.idle, working: t.working, foreground: t.foreground, bot: t.ansi11 || t.working, accent: t.accent, merged: cfg.colors.pr_merged || t.ansi13 || t.accent, index: cfg.colors.index || t.accent };
  const p = ctx?.prPeek ?? null;
  return prTokens(pr).map((k) => {
    const card = p && k.kind === "id";
    const el = h_flex().id(`${idPrefix}pr-${pr.number}-${k.kind}`).flex_none().gap(3).items_center().text_size(cfg.text_sizes.pr)
      // The PR section's color for this token when the layout has that section, else the tone.
      .text_color((cfg.prColors && prSectionColor(cfg.prColors, k.color, t)) || tone[k.tone] || t.muted)
      .when(!card, (x) => x.tooltip(k.tip))
      .when(Boolean(k.pulse), (x) => x.loop("opacity", { from: 0.35, to: 1, period: 1200 }))
      .child(div().font_family(cfg.glyph_font).child(k.text))
      .when(Boolean(k.count), (x) => x.child(div().font_weight(600).child(String(k.count))));
    let out = el;
    if (k.url) {
      out = el.cursor_pointer().rounded(4).px(3).font_family(MONO).hover((s) => s.bg(alpha(t.foreground, 0.08)).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); p?.hover.close(); }).on_mouse_up("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); cx.open_url(k.url); });
    }
    if (!card) return out;
    const key = `pr:${idPrefix}${k.url ?? pr.number}`;
    return prCard(t, prPalette(t, cfg, tone), pr, {
      key, trigger: out, open: p.hover.shown === key, armed: p.hover.armed, now: ctx.now, font: cfg.glyph_font, alpha,
      checkIcon: `${OWN}/check-circle-filled.svg`,
      linked: prLinked(t, cfg, pr, p),
      hover: (part, hovered, cx) => p.hover.over(key, part, hovered, cx),
      detail: p.hover.shown === key ? p.hover.detail : null,
      detailArmed: p.hover.detailArmed,
      hoverDetail: (name, part, hovered, cx) => p.hover.overDetail(key, name, part, hovered, cx),
    });
  });
}

function summaryDots(t, cfg, agents) { return statusDots(t, cfg, statusSummary(agents)); }

/** Status marks with their counts ([{status, count}], cards-model.js statusSummary). */
export function statusDots(t, cfg, counts) {
  return h_flex().flex_none().gap(5).items_center().children(counts.map(({ status, count }) =>
    h_flex().gap(2).items_center().child(statusMark(t, cfg, status, 9))
      .when(count > 1, (el) => el.child(div().text_size(cfg.text_sizes.summary).font_family(MONO).text_color(t.dim).child(String(count))))));
}

/** The nest mark: the right third of a space's card or row, lit, saying the drop nests under it. */
export function nestZone(t) {
  return div().absolute().top(0).right(0).h_full().w_1_3().flex().items_center().justify_center()
    .bg(alpha(t.accent, 0.16)).border_l_2().border_color(t.accent)
    .text_size(11).font_family(MONO).font_weight(700).text_color(t.accent).child("↳ nest");
}

/** One space's card. `sub`: a worktree card under its main space's. */
function spaceCard(t, cfg, n, ctx, sub) {
  const accent = cfg.colors.index_focused || t.accent;
  const jump = ctx.jumps.get(n.id) ?? null;
  const showAgents = n.expanded && n.agents.length > 0;
  const h = ctx.handlers(n);
  const branch = n.git?.branch ?? n.branch ?? null;
  const showBranch = branch && branch !== n.name && (cfg.show_default_branch || !["main", "master"].includes(branch));
  const g = n.git;
  const pr = ctx.prOf(branch);
  const sz = cfg.text_sizes;

  // The header band: the `header` color fading out to the right, a faint line under it when agents follow.
  const band = cfg.colors.header;
  let header = h_flex().id(`cards-space-header-${n.id}`).relative().h(26).gap(6).items_center().min_w(0).px(6)
    .when(Boolean(band), (el) => el.children(fadeRight(band)))
    .when(showAgents && Boolean(cfg.colors.header_divider), (el) => el.child(div().absolute().left(0).right(0).bottom(0).h(1).bg(cfg.colors.header_divider)))
    // The hover card (ctx.spacePeek, render/space-card.js) replaces the plain tooltip.
    .when(!ctx.spacePeek || ctx.popover, (el) => el.tooltip([n.name, branch && `branch ${branch}`, n.folder].filter(Boolean).join("\n")))
    // Names: main spaces white, worktrees blue, agents purple, branches gray. Space numbers
    // are blue, agent numbers purple; size and color carry the hierarchy.
    .child(ctx.em?.keycap(`space:${n.id}`, `em-space-${n.id}`) ?? div().flex_none().w(10).text_size(sz.space_index).font_family(MONO).font_weight(sub && !n.active ? 400 : 700)
      .text_color((sub ? (n.active ? cfg.colors.worktree_index_active : cfg.colors.worktree_index) : null) || (n.active ? cfg.colors.index_focused || t.accent : cfg.colors.index || t.dim)).child(String(jump ?? "")))
    // The name shrinks (truncated) too, so the buttons at the right always fit.
    .child(div().flex_initial().min_w(0).truncate()
      .text_size(sub ? sz.worktree : sz.space).font_weight(sub ? (n.active ? cfg.worktree_active_weight : cfg.worktree_weight) : n.active ? cfg.space_active_weight : cfg.space_weight)
      .text_color(sub ? (n.active ? cfg.colors.worktree_title_active : cfg.colors.worktree_title) || alpha(cfg.colors.index_focused || t.accent, n.active ? 1 : 0.85) : (n.active ? cfg.colors.space_title_active : cfg.colors.space_title) || t.foreground).child(n.name))
    .when(Boolean(showBranch), (el) => el.child(div().flex_initial().min_w(0).truncate().text_size(sz.branch).font_family(MONO).text_color(alpha(t.foreground, 0.38)).child(branch)))
    .when(g?.ahead > 0, (el) => el.child(div().flex_none().text_size(sz.branch).font_family(MONO).text_color(t.idle).child(`↑${g.ahead}`)))
    .when(g?.behind > 0, (el) => el.child(div().flex_none().text_size(sz.branch).font_family(MONO).text_color(t.blocked).child(`↓${g.behind}`)))
    // The notify mod watches one of its terminals (ctrl-b m): the TUI's orange $notify bell.
    .when(Boolean(ctx.watched?.(n.id)), (el) => el.child(div().id(`cards-notify-${n.id}`).flex_none().text_size(sz.notify).font_family(MONO).font_weight(700)
      .text_color(NOTIFY_COLOR).tooltip("Watching a command: you'll be notified when it finishes").child(NOTIFY_GLYPH)))
    .child(div().flex_1())
    .when(!showAgents && n.agents.length > 0, (el) => el.child(summaryDots(t, cfg, n.agents)))
    .when(Boolean(pr), (el) => el.child(h_flex().flex_none().gap(6).items_center().children(prBits(t, cfg, pr, "", ctx))))
    // Minimize (−); a minimized space shown in its open fold restores (+).
    .when(Boolean(h.newAgent) && !ctx.popover, (el) => el.child(newAgentButton(t, n, h.newAgent, ctx.newAgentTip)))
    .when(Boolean(h.minimize), (el) => el.child(minimizeButton(t, n, h.minimize)))
    .when(cfg.agent_children !== "off" && n.agents.length > 0, (el) => el.child(chevron(t, `cards-toggle-${n.id}`, n.expanded, h.toggle)));

  if (ctx.em?.dim(`space:${n.id}`)) header.opacity(DIM);
  if (ctx.spacePeek && !ctx.popover) {
    header = spacePeek(t, cfg, n, header, {
      open: ctx.spacePeek.isOpen(n),
      hover: (part, hovered, cx) => ctx.spacePeek.hover(n, part, hovered, cx),
      info: () => ({ ...ctx.spacePeek.of(n), jump, sub, pr, now: ctx.now, programOf: ctx.programOf, newAgent: h.newAgent, newAgentTip: ctx.newAgentTip }),
    });
  }
  // A blocked agent makes its card glow pink; a space an ez background create just made glows
  // green until it's shown (ez-jobs.js).
  const urgent = statusSummary(n.agents)[0]?.status ?? null;
  const fresh = !n.active && Boolean(ctx.fresh?.(n));
  const glow = urgent === "blocked" ? (statusColor(t, cfg.colors, urgent) || t[urgent]) : fresh ? freshColor(t, cfg) : null;
  const radius = sub ? 6 : 7;
  const card = v_flex().id(`cards-space-${n.id}`).relative().overflow_hidden().rounded(radius).border_1().min_w(0)
    .border_color(glow ? alpha(glow, 0.35) : alpha(t.foreground, 0.07))
    .bg(alpha(t.foreground, 0.025))
    .when(!n.active, (el) => el.hover((s) => s.bg(alpha(t.foreground, 0.05)).border_color(alpha(t.foreground, 0.12))))
    .when(Boolean(glow), (el) => el
      .child(gradient(alpha(glow, 0.13), alpha(glow, 0), 180))
      .child(div().absolute().top(0).left(0).size_full().rounded(radius).border_1().border_color(glow)
        .loop("opacity", { from: 0.1, to: 0.9, period: 1600 })))
    // The active space's border: a ring just inside the card's own (the card clips at its border, as
    // the glow's ring), on every card, faded to 0 unless active.
    .child(div().id(`cards-focus-${n.id}`).absolute().top(0).left(0).size_full().rounded(radius)
      .border_1().border_color(cfg.colors.active_border || accent).opacity(n.active ? 1 : 0).transition("opacity", FADE))
    .opacity(h.faded ? 0.45 : n.minimized && !ctx.popover ? 0.6 : 1).transition("opacity", FADE)
    .when(h.drop === "above" || h.drop === "below", (el) => el.child(div().absolute().left(6).right(6).h(2).rounded(1).bg(t.accent)
      .when(h.drop === "below", (l) => l.bottom(0)).when(h.drop === "above", (l) => l.top(0))))
    .on_mouse_down("left", h.down)
    .on_mouse_up("left", h.up)
    .on_mouse_move(h.move)
    .on_mouse_down("right", h.menu)
    .child(header);
  if (showAgents) {
    // Agents slide when their tabs move (main.js's Flip).
    const key = `agents:${n.id}`;
    ctx.flip?.list(key, n.agents.map((a) => a.address));
    // Rows run edge to edge (their own padding keeps the content in place), so the focus fill
    // reaches the card's sides; the last row's bottom padding lets it reach the bottom too.
    const last = n.agents.length - 1;
    card.child(v_flex().children(n.agents.map((a, i) => withPeek(t, cfg, a, ctx, slide(ctx, ghostRow(t, ctx, a, agentRow(t, cfg, a, ctx, n, i === last ? radius - 1 : 0).when(i === last, (el) => el.pb(3))), key, a.address)))));
  }
  // Dropping under this space: its right third (where the drag is) lit as the nest zone, over
  // everything the card draws.
  if (h.drop === "nest") card.child(nestZone(t));
  // An agent's tab dragged over this card: its border lit, and its rows already in it (ghostRow).
  if (h.tabDrop) card.child(div().absolute().top(0).left(0).size_full().rounded(radius).border_1().border_color(t.accent).bg(alpha(t.accent, 0.05)));
  return card;
}

/**
 * cardGroup(group, ctx) -> element: a space's card with its worktrees' cards hanging below it
 * on drawn elbows. ctx: { t, cfg, jumps, numbers, now, programOf(address),
 * prOf(branch), agentPrOf(agent, space), watched(spaceId), activityOf(agent), focusAgent(address), agentMenu(agent, cx), handlers(node),
 * fresh(node), creatingUnder(node) }.
 */
/** Space between a space's card and its worktree cards (px). */
export const CARD_GAP = 10;
/** How far each level of worktree cards is indented (px): its elbow's width. */
export const CARD_INDENT = 18;

export function cardGroup({ main, worktrees }, ctx) {
  return main.more ? slideMore(ctx, main) : cardBranch(main, nestCards(worktrees), ctx, false);
}

/** A space's minimize (−) or restore (+) button, in its header. */
/** The header's +: a new agent tab in this space (main.js newAgent: settings.json's on_new_space). */
function newAgentButton(t, n, onClick, tip) {
  return div().id(`cards-new-agent-${n.id}`).flex_none().size(16).flex().items_center().justify_center().rounded(4)
    .text_size(14).font_family(MONO).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(alpha(t.foreground, 0.08)).text_color(t.foreground))
    .tooltip(n.machine ? "New tab" : tip || "New tab")
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); })
    .child("+");
}

function minimizeButton(t, n, onClick) {
  return div().id(`cards-minimize-${n.id}`).flex_none().size(16).flex().items_center().justify_center().rounded(4)
    .text_size(13).font_family(MONO).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(alpha(t.foreground, 0.08)).text_color(t.foreground))
    .tooltip(n.minimized ? "Restore" : "Minimize")
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); })
    .child(n.minimized ? "+" : "−");
}

/** The "+N more" row ending a sibling list with minimized spaces (cards-model.js foldMinimized):
 *  their agents' status dots; a click opens or closes the fold. */
function slideMore(ctx, node) {
  const row = moreRow(ctx, node);
  return ctx.cardsKey ? slide(ctx, row, ctx.cardsKey, node.id) : row;
}

function moreRow(ctx, node) {
  const { t, cfg } = ctx;
  const { key, count, agents, open } = node.more;
  const row = moreLine(ctx, node);
  // Folded, the row's hover card lists what it hides; unfolded, they are in the list already.
  const m = ctx.moreCard;
  if (open || !m) return row;
  const hk = `more:${key}`;
  return moreCard(t, node.more, row, {
    id: `cards-more-card-${key}`, open: m.hover.shown === hk, armed: m.hover.armed,
    hover: (part, hovered, cx) => m.hover.over(hk, part, hovered, cx),
    draw: () => hiddenCards(ctx, node.more.spaces, m),
  });
}

/** The hidden spaces as the sidebar draws them, for the "+N more" hover card: the same cards,
 *  activity, expand chevron and agent hover cards (their own controller, main.js innerHover),
 *  without drag, PR cards or slides; a click opens the space,
 *  its + restores it, an agent row focuses it. */
function hiddenCards(ctx, spaces, m) {
  const noop = () => {};
  const inner = {
    ...ctx, popover: true, cardsKey: null, flip: null, peek: m.peek, prPeek: null, ghost: null, draggedTab: null,
    shownOpacity: null, creatingUnder: null, fresh: null,
    pressAgent: noop, agentMenu: noop, moveAgent: noop, liftedTab: null,
    focusAgent: (address) => { m.hover.close(); m.peek.close(); ctx.focusAgent(address); },
    handlers: (s) => ({
      faded: false, drop: null, tabDrop: false, down: noop, move: noop, menu: noop, toggle: ctx.handlers(s).toggle,
      up: (_e, cx) => { m.hover.close(); m.peek.close(); m.select(s.id); cx.notify(); },
      minimize: (_e, cx) => { m.hover.close(); m.peek.close(); m.restore(s.id, cx); },
    }),
  };
  const groups = [];
  for (const n of spaces) {
    if (n.depth === 0 || !groups.length) groups.push({ main: { ...n, depth: 0 }, worktrees: [] });
    else groups[groups.length - 1].worktrees.push(n);
  }
  return groups.map((g) => cardBranch(g.main, nestCards(g.worktrees), inner, false));
}

function moreLine(ctx, node) {
  const { t, cfg } = ctx;
  const { key, count, agents, open } = node.more;
  return h_flex().id(`cards-more-${key}`).opacity(ctx.shownOpacity?.(node.id) ?? 1).transition("opacity", FADE).h(22).px(6).gap(6).items_center().min_w(0).rounded(6)
    .text_size(cfg.text_sizes.fold).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(alpha(t.foreground, 0.05)).text_color(t.foreground))
    .when(open, (el) => el.tooltip("Hide minimized spaces"))
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); ctx.moreCard?.hover.close(); }).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); ctx.toggleMore?.(key, cx); })
    .child(div().flex_none().text_color(alpha(cfg.colors.space_title || t.foreground, 0.6)).child(open ? "show fewer" : `+${count} more`))
    .child(div().flex_1())
    .when(!open && agents.length > 0, (el) => el.child(summaryDots(t, cfg, agents)));
}

/** An item of a list that slides when reordered, when the caller passed a Flip. */
const slide = (ctx, el, key, id) => (ctx.flip ? ctx.flip.item(el, key, id) : el);

/** The green of a new space and a "creating" card. */
const freshColor = (t, cfg) => cfg.colors.fresh || t.ansi2 || t.idle;

/** A worktree an ez background create is still making: a dashed placeholder card (ez-jobs.js). */
function creatingCard(t, cfg, c) {
  const green = freshColor(t, cfg);
  return h_flex().id(`cards-creating-${c.id}`).h(28).px(8).gap(7).items_center().min_w(0).rounded(6)
    .border_1().border_dashed().border_color(alpha(green, 0.5)).bg(alpha(green, 0.05))
    .tooltip(c.stage ? `ez: ${c.stage}` : "ez is making this worktree")
    .child(div().flex_none().text_size(cfg.text_sizes.worktree).text_color(green).loop("opacity", { from: 0.3, to: 1, period: 900 }).child("●"))
    .child(div().flex_initial().min_w(0).truncate().text_size(cfg.text_sizes.worktree).text_color(alpha(t.foreground, 0.7)).child(c.name))
    .child(div().flex_1())
    .child(div().flex_none().text_size(cfg.text_sizes.branch).text_color(t.dim).child("creating…"));
}

/** A space's card with the cards under it, each on an elbow; deeper levels nest the same way.
 *  A main space also gets the "creating" cards of ez jobs making worktrees of its repo, last. */
function cardBranch(node, children, ctx, sub) {
  const { t, cfg } = ctx;
  // Every card slides from where it was drawn, also into or out of a nesting (main.js's Flip, one
  // list of all the cards: each card is followed by CARD_GAP, in a group or after it).
  const card = spaceCard(t, cfg, node, ctx, sub);
  // A space being minimized fades out with its nesting; one just shown fades in (main.js).
  const group = v_flex().id(`cards-branch-group-${node.id}`).gap(CARD_GAP).min_w(0)
    .opacity(ctx.shownOpacity?.(node.id) ?? 1).transition("opacity", FADE)
    .child(ctx.cardsKey ? slide(ctx, card, ctx.cardsKey, node.id) : card);
  const pending = sub ? [] : (ctx.creatingUnder?.(node) ?? []);
  children = [...children, ...pending.map((c) => ({ creating: c }))];
  const idOf = (c) => c.creating ? `creating:${c.creating.id}` : c.node.id;
  children.forEach((c, i) => {
    const last = i === children.length - 1;
    const line = cfg.colors.connector || alpha(t.foreground, 0.14);
    // The elbow and rail reach up and down through the gap to meet the cards around them.
    group.child(h_flex().id(`cards-branch-${idOf(c)}`).items_start().min_w(0)
      .child(div().relative().flex_none().w(CARD_INDENT).self_stretch()
        .child(div().absolute().left(11).top(-CARD_GAP).w(7).h(13 + CARD_GAP).border_l(1).border_b(1).rounded_bl(6).border_color(line))
        .when(!last, (el) => el.child(div().absolute().left(11).top(12).bottom(-CARD_GAP).w(1).bg(line))))
      .child(div().flex_1().min_w(0).child(c.creating ? creatingCard(t, cfg, c.creating) : c.node.more ? slideMore(ctx, c.node) : cardBranch(c.node, c.children, ctx, true))));
  });
  return group;
}
