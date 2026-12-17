// The hover card of an agent row (cards style): the session's title, the last prompt you sent,
// the agent's last reply and its recap, then a divider and what it is up to (with a recap, the recap comes first and the last turn
// folds under it): status and for how
// long, model and context, branch and folder. `peek` is peek.js's parsePeek result, or null for
// an agent without a transcript (title and status only).

import { div } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { statusColor } from "../glyphs.js";
import { alpha, age } from "../cards-model.js";
import { tokens, modelName, tilde, plain } from "../agent-model/peek.js";
import { isRunning } from "../agent-model/lineage.js";
import { metaRow } from "./copy-row.js";

const WIDTH = 380;
const PAD = 14;
const UNROLL = { duration: 260, easing: "ease-out" };
const FADE = { duration: 140, easing: "ease-out" };
const MONO = "Nerdwand Mono";
const PROMPT = "#a78bfa"; // the prompt bubble's purple
const BRANCH = "\u{E725}"; // nf-dev-git_branch
const FOLDER = "\u{F07B}"; // nf-fa-folder
const RECAP = "\u{F0450}"; // nf-md-restore
const CHEVRON_RIGHT = "\u{F0142}"; // nf-md-chevron_right
const CHEVRON_DOWN = "\u{F0140}"; // nf-md-chevron_down
const FORK = "⑂";

// At most `lines` lines of wrapped text (no line clamp here: a max height cuts the rest).
const clamp = (el, size, lines) => el.whitespace_normal().line_height(`${size * 1.4}px`).max_h(size * 1.4 * lines).overflow_hidden();

const section = (label, t) => div().text_size(9.5).font_weight(600).text_color(alpha(t.dim, 0.9)).child(label.toUpperCase());

// Fork lineage (mods/fork, lineage.js): the chat this one was forked from and the forks made from
// it, each a link that focuses its terminal or resumes it in a new space (fork.open). A green dot
// marks a running chat.
function lineage(t, a, info, cfg, now) {
  const { parent, forks, more } = info.lineage;
  const row = (k, key) => h_flex().id(`peek-link-${a.address}-${key}`).gap(7).items_center().min_w(0).px(6).py(3).rounded(5)
    .when(Boolean(k.transcript), (el) => el.cursor_pointer().hover((s) => s.bg(alpha(t.foreground, 0.07)))
      .on_click((_e, cx) => { cx.stop_propagation(); info.openLink?.(k.transcript, cx); }))
    .when(Boolean(info.link) && !info.nested, (el) => el.on_hover((hovered, cx) => info.link.hover(k, "row", hovered, cx)))
    .child(div().size(6).flex_none().rounded(3).bg(isRunning(k.id, info.terminals) ? t.ansi2 : alpha(t.dim, 0.45)))
    .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.accent).child(k.label));
  // A link is the trigger of a nested card for its chat (D3); the nested card's own links are not (no third level).
  const link = (k, key) => {
    if (!info.link || info.nested) return row(k, key);
    const id = `peek-link-pop-${a.address}-${key}`;
    if (!info.link.isOpen(k)) return Popup.new(id, row(k, key)).anchor("left_center");
    const { agent, info: i } = info.link.of(k);
    return Popup.new(id, row(k, key)).anchor("left_center").content(clip(t, cfg, agent, { ...i, nested: true }, now, (hovered, cx) => info.link.hover(k, "card", hovered, cx)));
  };
  const box = v_flex().gap(3).min_w(0);
  if (parent) box.child(section(`${FORK} Forked from`, t)).child(link(parent, "parent"));
  if (forks.length) {
    box.child(div().when(Boolean(parent), (el) => el.mt(4)).child(section(`${FORK} ${forks.length + more} fork${forks.length + more === 1 ? "" : "s"}`, t)));
    forks.forEach((k, i) => box.child(link(k, i)));
    if (more) box.child(div().px(6).text_size(10.5).text_color(t.dim).child(`+${more} more`));
  }
  return box;
}

function body(t, cfg, a, info, now) {
  const p = info.peek;
  const color = (!info.notRunning && statusColor(t, cfg.colors, a.status)) || t.dim;
  const since = age(a.since, now);
  const title = p?.title || info.name || a.address;

  const card = v_flex().id(`cards-peek-body-${a.address}`).w(WIDTH).gap(10).p(PAD).rounded(10)
    .bg(t.raised ?? t.chrome).border_1().border_color(alpha(t.foreground, 0.1)).shadow_lg()
    .child(h_flex().gap(8).items_center().min_w(0)
      .child(div().size(8).flex_none().rounded(4).bg(color))
      .child(clamp(div().flex_1().min_w(0).text_size(14).font_weight(650).text_color(t.foreground), 14, 2).child(title)));

  if (p?.prompt) {
    // Your prompt as a chat bubble: a purple fill with a `❯` in front, as Claude Code marks it.
    card.child(h_flex().gap(8).items_start().min_w(0).px(10).py(7).rounded(8)
      .bg(alpha(PROMPT, 0.22)).border_1().border_color(alpha(PROMPT, 0.32))
      .child(div().flex_none().font_family(MONO).text_size(12).line_height(`${12 * 1.4}px`).text_color(PROMPT).child("❯"))
      .child(clamp(div().flex_1().min_w(0).text_size(12).text_color(t.foreground), 12, 3).child(plain(p.prompt))));
  }
  const reply = (lines) => clamp(div().text_size(12).text_color(alpha(t.foreground, 0.78)), 12, lines).child(plain(p.reply));
  if (p?.recap) {
    card.child(h_flex().gap(7).items_start().min_w(0).p(8).rounded(6).bg(alpha(t.accent, 0.07))
      .child(div().flex_none().font_family(MONO).text_size(12).text_color(alpha(t.accent, 0.8)).child(RECAP))
      .child(clamp(div().flex_1().min_w(0).italic().text_size(11.5).text_color(alpha(t.foreground, 0.65)), 11.5, 4).child(plain(p.recap))));
    // With a recap, the last turn folds under it: click its header to open it.
    if (p.reply) {
      const open = Boolean(info.expanded);
      card.child(v_flex().gap(4).min_w(0)
        .child(h_flex().id(`peek-turn-${a.address}`).gap(5).items_center().cursor_pointer().rounded(4)
          .hover((s) => s.opacity(1)).opacity(0.85)
          .on_click((_e, cx) => { cx.stop_propagation(); info.toggle?.(cx); })
          .child(section("Last turn", t))
          .child(div().font_family(MONO).text_size(10).text_color(t.dim).child(open ? CHEVRON_DOWN : CHEVRON_RIGHT)))
        .when(open, (el) => el.child(reply(12))));
    }
  } else if (p?.reply) {
    card.child(v_flex().gap(4).min_w(0).child(section("Last turn", t)).child(reply(6)));
  }
  if (info.lineage) card.child(lineage(t, a, info, cfg, now));
  if (info.loading && !p) card.child(div().text_size(11.5).text_color(t.dim).child("Reading the transcript…"));

  // ---- divider and the idle detail
  const model = [modelName(p?.model), p?.context ? `${tokens(p.context)} context` : null].filter(Boolean).join(" · ");
  const branch = p?.branch || info.branch;
  const cwd = p?.cwd || info.cwd;
  const folder = tilde(cwd, info.home);

  card.child(div().h(1).bg(alpha(t.foreground, 0.08)))
    .child(h_flex().gap(8).items_center().min_w(0)
      .child(h_flex().flex_none().gap(5).items_center().px(7).h(18).rounded(9).bg(alpha(color, 0.14))
        .child(div().size(6).rounded(3).bg(color))
        .child(div().text_size(10.5).font_weight(600).text_color(color).child(`${info.notRunning ? "not running" : a.status ?? "unknown"}${since ? ` · ${since}` : ""}`)))
      .child(div().flex_1())
      .when(Boolean(model), (el) => el.child(div().flex_none().truncate().text_size(10.5).text_color(t.dim).child(model))))
    .child(v_flex().gap(1).min_w(0)
      .when(Boolean(branch), (el) => el.child(metaRow(t, { id: `peek-branch-${a.address}`, glyph: BRANCH, text: branch, copy: info.copy })))
      .when(Boolean(folder), (el) => el.child(metaRow(t, { id: `peek-folder-${a.address}`, glyph: FOLDER, text: folder, value: cwd, copy: info.copy }))));
  return card;
}

// The card unrolls from the row's edge, left to right: a clip from 0 to its full width (`armed`
// comes a frame after it opens, so the width change is a transition).
function clip(t, cfg, a, i, now, onHover) {
  return div().id(`cards-peek-clip-${a.address}`).flex_none().overflow_hidden().rounded(10)
    .w(i.armed ? WIDTH : 0).opacity(i.armed ? 1 : 0)
    .transition("width", UNROLL).transition("opacity", FADE)
    .on_hover(onHover)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // a press on the card is not a press on the row under it
    .child(body(t, cfg, a, i, now).flex_none());
}

/**
 * `row` with its hover card beside it. The open state is main.js's (`hover` below), not a
 * HoverCard's: base's card lost its own state on a press inside it, so a click on "Last turn"
 * closed it. `info()`: { name, peek, loading, branch, cwd, home, expanded, armed, toggle(cx), copy(text, cx), lineage, terminals, openLink(transcript, cx), notRunning, nested, link: { isOpen(k), hover(k, part, hovered, cx), of(k) -> { agent, info } } }, asked for
 * only while the card is open. `hover(part, hovered, cx)`: the row ("row") or the card ("card")
 * gained or lost the pointer; `open`: whether to draw the card.
 */
export function peekCard(t, cfg, a, row, { info, open, hover, now }) {
  const trigger = row.on_hover((hovered, cx) => hover("row", hovered, cx));
  if (!open) return Popup.new(`cards-peek-${a.address}`, trigger).anchor("left_center");
  const i = info();
  // The card unrolls from the row's edge, left to right: a clip from 0 to its full width (`armed`
  // comes a frame after it opens, so the width change is a transition).
  const card = clip(t, cfg, a, i, now, (hovered, cx) => hover("card", hovered, cx));
  return Popup.new(`cards-peek-${a.address}`, trigger).anchor("left_center").content(card);
}
