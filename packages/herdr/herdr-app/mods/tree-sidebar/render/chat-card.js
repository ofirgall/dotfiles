// Chats mode drawing (cards style): a card per group in the look of a space card (render/cards.js),
// its header band with the name, a kind tag, status dots or the folded counts, + and a fold chevron;
// chat rows as one-line rows with the ctrl+N number, a status mark (filled when running, hollow when
// closed) and the title; forks and nested chats on elbows; a "Show N more" row and, while closed chats are revealed, a "Show less" row; repo and user-group headers have a search button. The hover card of a
// row (chatPeek) is the space card's popup with the chat's facts and its actions.
// gpui-kit only; main.js hands over the cards (agent-model/conversations.js build) and the handlers.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { alpha, age } from "../cards-model.js";
import { statusColor } from "../glyphs.js";
import { fadeRight, statusMark, statusDots, nestZone, FADE, stop, chevron, pill } from "./cards.js";
import { metaRow } from "./copy-row.js";
import { tilde } from "../agent-model/peek.js";
import { kindTag, foldedText, rowLook, actionsOf } from "../chats-model.js";

const MONO = "Nerdwand Mono";
const WIDTH = 360;
const PAD = 14;
const UNROLL = { duration: 260, easing: "ease-out" };
const PEEK_FADE = { duration: 140, easing: "ease-out" };
const BRANCH = "\u{E725}";
const FOLDER = "\u{F07B}";
const MACHINE = "\u{F0379}";
const FORK = "\u{F402}";
const dom = (id) => String(id).replace(/\0/g, "|");

/** A hollow status mark: a closed chat. */
const hollow = (t, size) => div().flex_none().size(size - 2).rounded(size).border_1().border_color(alpha(t.dim, 0.75));

// ---- rows

/**
 * One chat row. o = { focused, mark ("nest" | "above" | "below" | null), faded, now,
 *   on: { click(e, cx), menu(e, cx), down(e, cx), up(e, cx), move(e, cx) } }.
 */
function chatRow(t, cfg, row, o, corner = 0) {
  const look = rowLook(row);
  const color = look.status ? statusColor(t, cfg.colors, look.status) || t.dim : t.dim;
  const focusColor = cfg.colors.tab_focused || t.accent;
  const since = age(row.at, o.now);
  const text = look.grey ? alpha(t.foreground, 0.4) : look.dim ? alpha(t.foreground, 0.55) : cfg.colors.agent_title || alpha(focusColor, 0.85);
  const id = dom(row.id);
  const pad = 6 + row.depth * 14;
  const head = h_flex().h(22).gap(7).items_center().min_w(0)
    .child(div().flex_none().w(10).text_size(cfg.text_sizes.agent_index).font_family(MONO)
      .text_color(o.focused ? cfg.colors.agent_index_focused || focusColor : cfg.colors.agent_index || alpha(focusColor, 0.6)).child(look.number))
    .child(look.mark === "filled" ? statusMark(t, cfg, look.status, 11, row.id, cfg.text_sizes.check) : hollow(t, 11))
    .child(div().flex_initial().min_w(0).truncate().text_size(cfg.text_sizes.agent).text_color(o.focused ? cfg.colors.agent_title_focused || focusColor : text)
      .when(o.focused && cfg.focused_agent_bold, (el) => el.font_bold()).child(row.title))
    .when(look.fork && Boolean(cfg.fork_glyph || FORK), (el) => el.child(div().flex_none().font_family(cfg.glyph_font).text_size(11).text_color(t.dim).child(cfg.fork_glyph || FORK)))
    .child(div().flex_1())
    .when(Boolean(since) && !row.running, (el) => el.child(div().flex_none().font_family(MONO).text_size(10.5).text_color(alpha(t.dim, 0.8)).child(since)));
  const el = v_flex().id(`chat-row-${id}`).relative().pl(pad).pr(10).min_w(0).cursor_pointer()
    .when(!o.focused && row.status === "blocked" && row.running, (e) => e.bg(alpha(color, 0.08)))
    .when(o.focused, (e) => e.bg(cfg.colors.focused_row || alpha(focusColor, 0.1)).rounded_bl(corner).rounded_br(corner))
    .when(!o.focused, (e) => e.hover((s) => s.bg(alpha(t.foreground, 0.045))))
    .when(o.faded, (e) => e.opacity(0.45))
    .on_click((e, cx) => o.on.click?.(e, cx))
    .on_mouse_down("right", (e, cx) => o.on.menu?.(e, cx))
    .on_mouse_down("left", (e, cx) => o.on.down?.(e, cx))
    .on_mouse_up("left", (e, cx) => o.on.up?.(e, cx))
    .on_mouse_move((e, cx) => o.on.move?.(e, cx));
  // Nested rows hang on an elbow from the row above.
  if (row.depth > 0) {
    const line = cfg.colors.connector || alpha(t.foreground, 0.14);
    el.child(div().absolute().left(pad - 11).top(-6).w(8).h(17).border_l(1).border_b(1).rounded_bl(5).border_color(line));
  }
  el.child(head);
  if (o.mark === "above" || o.mark === "below") {
    el.child(div().absolute().left(6).right(6).h(2).rounded(1).bg(t.accent).when(o.mark === "below", (l) => l.bottom(0)).when(o.mark === "above", (l) => l.top(0)));
  }
  if (o.mark === "nest") el.child(nestZone(t));
  return el;
}

function moreRow(t, cfg, row, o) {
  return h_flex().id(`chat-more-${dom(row.id)}`).h(22).px(6).gap(6).items_center().min_w(0).rounded(6)
    .text_size(cfg.text_sizes.fold).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(alpha(t.foreground, 0.05)).text_color(t.foreground))
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); o.more(row, cx); })
    .child(div().flex_none().text_color(alpha(cfg.colors.space_title || t.foreground, 0.6)).child(`Show ${row.hidden} more`));
}

/** "Show less": hides the revealed closed chats again (the model's `less` row), drawn as the "Show N more" row. */
function lessRow(t, cfg, row, o) {
  return h_flex().id(`chat-less-${dom(row.id)}`).h(22).px(6).gap(6).items_center().min_w(0).rounded(6)
    .text_size(cfg.text_sizes.fold).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(alpha(t.foreground, 0.05)).text_color(t.foreground))
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); o.less(row, cx); })
    .child(div().flex_none().text_color(alpha(cfg.colors.space_title || t.foreground, 0.6)).child("Show less"));
}

// ---- hover card

function peekBody(t, cfg, row, i) {
  const accent = cfg.colors.index_focused || t.accent;
  const color = row.running ? statusColor(t, cfg.colors, i.status) || t.dim : t.dim;
  const card = v_flex().id(`chat-peek-body-${dom(row.id)}`).w(WIDTH).gap(10).p(PAD).rounded(10)
    .bg(t.raised ?? t.chrome).border_1().border_color(alpha(t.foreground, 0.1)).shadow_lg();
  card.child(h_flex().gap(9).items_center().min_w(0)
    .child(div().flex_none().size(24).rounded(6).flex().items_center().justify_center().bg(alpha(accent, 0.16)).border_1().border_color(alpha(accent, 0.3))
      .font_family(MONO).text_size(12).font_weight(700).text_color(accent).child(i.number ?? "·"))
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(14).font_weight(650).text_color(t.foreground).child(i.title))
      .child(div().truncate().text_size(10.5).text_color(t.dim).child([i.agent, i.account].filter(Boolean).join(" · ")))));
  card.child(h_flex().gap(6).items_center().flex_wrap()
    .child(h_flex().flex_none().gap(5).items_center().px(7).h(18).rounded(9).bg(alpha(color, 0.14))
      .child(row.running ? div().size(6).rounded(3).bg(color) : hollow(t, 8))
      .child(div().text_size(10.5).font_weight(600).text_color(color).child(row.running ? `${i.status ?? "running"}${i.ago ? ` · ${i.ago}` : ""}` : "not running"))));
  if (i.lastPrompt || i.lastReply) {
    const clamp = (el) => el.whitespace_normal().line_height(`${12 * 1.4}px`).max_h(12 * 1.4 * 3).overflow_hidden();
    const lines = v_flex().gap(6).min_w(0).p(8).rounded(8).bg(alpha(t.foreground, 0.035)).border_1().border_color(alpha(t.foreground, 0.05));
    if (i.lastPrompt) lines.child(clamp(div().text_size(12).text_color(alpha(t.foreground, 0.85)).child(`» ${i.lastPrompt}`)));
    if (i.lastReply) lines.child(clamp(div().text_size(12).text_color(t.dim).child(i.lastReply)));
    card.child(lines);
  }
  if (i.fork) card.child(h_flex().gap(6).items_center().min_w(0).text_size(11).text_color(t.dim)
    .child(div().flex_none().font_family(cfg.glyph_font).child(FORK)).child(div().flex_1().min_w(0).truncate().child(`forked from ${i.fork}`)));
  card.child(div().h(1).bg(alpha(t.foreground, 0.08)));
  card.child(v_flex().gap(1).min_w(0)
    .when(Boolean(i.place), (el) => el.child(metaRow(t, { id: `chat-peek-place-${dom(row.id)}`, glyph: "\u{F489}", text: i.place })))
    .when(Boolean(i.machine), (el) => el.child(metaRow(t, { id: `chat-peek-machine-${dom(row.id)}`, glyph: MACHINE, text: i.machine })))
    .when(Boolean(i.branch), (el) => el.child(metaRow(t, { id: `chat-peek-branch-${dom(row.id)}`, glyph: BRANCH, text: i.branch, copy: i.copy })))
    .when(Boolean(i.folder), (el) => el.child(metaRow(t, { id: `chat-peek-folder-${dom(row.id)}`, glyph: FOLDER, text: tilde(i.folder, i.home), value: i.folder, copy: i.copy })))
    .when(Boolean(i.model || i.messages), (el) => el.child(metaRow(t, { id: `chat-peek-model-${dom(row.id)}`, glyph: "\u{F06A9}", text: [i.model, i.messages ? `${i.messages} messages` : null].filter(Boolean).join(" · ") }))));
  if (i.actions.length) {
    card.child(h_flex().gap(6).items_center().flex_wrap().children(i.actions.map((a, k) => {
      const first = k === 0;
      return h_flex().id(`chat-peek-act-${a.id}-${dom(row.id)}`).flex_none().h(22).px(9).items_center().rounded(6).cursor_pointer()
        .border_1().border_color(first ? cfg.colors.active_border || alpha(t.accent, 0.5) : alpha(t.foreground, 0.12))
        .bg(first ? cfg.colors.focused_row || alpha(t.accent, 0.2) : alpha(t.foreground, 0.04))
        .hover((s) => s.bg(alpha(t.foreground, 0.1)))
        .text_size(11).font_weight(first ? 600 : 500).text_color(first ? cfg.colors.agent_title_focused || t.accent : t.foreground)
        .on_mouse_down("left", stop)
        .on_click((e, cx) => { cx.stop_propagation(); i.act(a.id, cx); })
        .child(a.label);
    })));
  }
  return card;
}

/** `trigger` (the row) with the chat's hover card beside it. info(): see peekBody (hoverFacts plus copy, act(id, cx), actions, home, armed, ago, lastPrompt, lastReply). */
function chatPeek(t, cfg, row, trigger, { info, open, hover }) {
  const el = trigger.on_hover((hovered, cx) => hover("row", hovered, cx));
  const key = `chat-peek-${dom(row.id)}`;
  if (!open) return Popup.new(key, el).anchor("left_center");
  const i = info();
  const card = div().id(`${key}-clip`).flex_none().overflow_hidden().rounded(10)
    .w(i.armed ? WIDTH : 0).opacity(i.armed ? 1 : 0)
    .transition("width", UNROLL).transition("opacity", PEEK_FADE)
    .on_hover((hovered, cx) => hover("card", hovered, cx))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(peekBody(t, cfg, row, i).flex_none());
  return Popup.new(key, el).anchor("left_center").content(card);
}

// ---- cards

/**
 * One card. ctx = { now, focusedTerminal, markOf(row) -> "nest" | "above" | "below" | null, fadedOf(row), litHeader(card) -> bool,
 *   headerOf(card) -> { toggle(cx), add(cx) | null, search(cx) | null (cards with a scope), menu(cx), move(e, cx), leave(cx), up(e, cx) },
 *   row(row): { click, menu, down, up, move }, more(row, cx), less(row, cx),
 *   peek: { isOpen(row), hover(row, part, hovered, cx), info(row) } | null }
 */
export function chatCard(t, cfg, card, ctx) {
  const band = cfg.colors.header;
  const tag = kindTag(card);
  const open = !card.folded;
  const h = ctx.headerOf(card);
  const lit = ctx.litHeader?.(card);
  const header = h_flex().id(`chat-card-header-${dom(card.id)}`).relative().h(26).gap(6).items_center().min_w(0).px(6).cursor_pointer()
    .when(Boolean(band), (el) => el.children(fadeRight(band)))
    .when(open && card.rows.length > 0 && Boolean(cfg.colors.header_divider), (el) => el.child(div().absolute().left(0).right(0).bottom(0).h(1).bg(cfg.colors.header_divider)))
    .when(Boolean(lit), (el) => el.bg(alpha(t.accent || t.foreground, 0.28)))
    .on_click((_e, cx) => h.toggle(cx))
    .on_mouse_down("right", (_e, cx) => h.menu(cx))
    .on_mouse_move((e, cx) => h.move?.(e, cx))
    .on_hover((hv, cx) => { if (!hv) h.leave?.(cx); })
    .on_mouse_up("left", (e, cx) => h.up?.(e, cx))
    .child(div().flex_none().w(10))
    .child(div().flex_initial().min_w(36).truncate().text_size(cfg.text_sizes.space).font_weight(cfg.space_weight).text_color(cfg.colors.space_title || t.foreground).child(card.title))
    .when(Boolean(tag), (el) => el.child(pill(tag === "offline" ? t.blocked : t.dim, tag, 10)))
    .child(div().flex_1())
    .when(card.folded, (el) => el.child(div().flex_initial().min_w(0).truncate().text_size(cfg.text_sizes.fold).text_color(t.dim).child(foldedText(card))))
    .when(!card.folded && card.counts.status.length > 0 && card.rows.length === 0, (el) => el.child(statusDots(t, cfg, card.counts.status)))
    .when(Boolean(h.search) && Boolean(card.scope) && !card.offline, (el) => el.child(div().id(`chat-card-search-${dom(card.id)}`).flex_none().size(16).flex().items_center().justify_center().rounded(4)
      .text_color(t.dim).cursor_pointer().hover((s) => s.bg(alpha(t.foreground, 0.08)).text_color(t.foreground))
      .tooltip(`Search chats in ${card.title}`).on_mouse_down("left", stop).on_mouse_up("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); h.search(cx); }).child(svg("mods/workspace-chrome/search.svg").size(11))))
    .when(Boolean(h.add) && !card.offline, (el) => el.child(div().id(`chat-card-add-${dom(card.id)}`).flex_none().size(16).flex().items_center().justify_center().rounded(4)
      .text_size(14).font_family(MONO).text_color(t.dim).cursor_pointer().hover((s) => s.bg(alpha(t.foreground, 0.08)).text_color(t.foreground))
      .tooltip(`New chat in ${card.title}`).on_mouse_down("left", stop).on_mouse_up("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); h.add(cx); }).child("+")))
    .child(chevron(t, `chat-card-chevron-${dom(card.id)}`, open, (_e, cx) => h.toggle(cx)));
  const out = v_flex().id(`chat-card-${dom(card.id)}`).relative().overflow_hidden().rounded(7).border_1().min_w(0)
    .border_color(alpha(t.foreground, 0.07)).bg(alpha(t.foreground, 0.025))
    .opacity(card.offline ? 0.5 : 1).transition("opacity", FADE)
    .child(header);
  if (open && card.rows.length) {
    const rows = card.rows;
    const last = rows.length - 1;
    out.child(v_flex().children(rows.map((row, i) => {
      if (row.kind === "more") return moreRow(t, cfg, row, ctx);
      if (row.kind === "less") return lessRow(t, cfg, row, ctx);
      const el = chatRow(t, cfg, row, {
        focused: Boolean(row.terminal) && row.terminal === ctx.focusedTerminal && !row.offline,
        mark: ctx.markOf(row), faded: ctx.fadedOf(row), now: ctx.now, on: ctx.row(row),
      }, i === last ? 6 : 0).when(i === last, (e) => e.pb(3));
      return ctx.peek && !row.offline
        ? chatPeek(t, cfg, row, el, { open: ctx.peek.isOpen(row), hover: (part, hv, cx) => ctx.peek.hover(row, part, hv, cx), info: () => ctx.peek.info(row) })
        : el;
    })));
  }
  return out;
}

/** A machine's heading above its cards (shown once more than this computer is listed); a click folds its cards. */
export function machineHead(t, cfg, { name, online, folded, toggle }) {
  return h_flex().id(`chat-machine-${dom(name)}`).h(26).flex_none().px(8).gap(7).items_center().text_size(11).text_color(t.dim)
    .cursor_pointer().rounded(6).hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => toggle?.(cx))
    .child(div().flex_1().truncate().font_weight(400).italic().text_color(cfg.colors.space_title || t.foreground).child(name))
    .when(!online, (el) => el.child(div().flex_none().child("offline")))
    .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none());
}

export { actionsOf };
