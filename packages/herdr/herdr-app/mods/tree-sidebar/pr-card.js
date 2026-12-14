// The hover card of a pull request (tree-sidebar's cards and the pull-requests panel): title and
// state, checks, review and threads, the description's excerpt, diff size, reviewers, the latest
// review comment and the agents working on its branch. Copied byte-identically into
// pull-requests/ (pull-requests/test/pr-card-sync.test.js keeps the copies equal), so it imports
// nothing mod-specific: colors, `alpha` and the glyph font come in through the arguments.

import { div } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { excerpt, reviewerList, ago, diffLine } from "./pr-peek.js";

const WIDTH = 380;
const PAD = 14;
const UNROLL = { duration: 260, easing: "ease-out" };
const FADE = { duration: 140, easing: "ease-out" };
const PROMPT = "#a78bfa"; // the bubble's purple (the agent card's prompt bubble)

const G = {
  conflict: "\u{F182B}",
  approved: "\u{F0008}",
  changes: "\u{F12DF}",
  required: "\u{F0208}",
  threads: "\u{F017A}",
  bot_threads: "\u{F06A9}",
  ci_pass: "\u{F058}",
  ci_fail: "\u{F530}",
  ci_pending: "\u{EAD2}",
  draft: "\u{25CC}",
  queued: "\u{F4DB}",
  merged: "\u{EBAB}",
  comment: "\u{F0E5}",
};

// At most `lines` lines of wrapped text (a max height cuts the rest).
const clamp = (el, size, lines) => el.whitespace_normal().line_height(`${size * 1.4}px`).max_h(size * 1.4 * lines).overflow_hidden();

/** [{ text, color }] of the state word: draft, queued, merged Xh, open. */
function stateOf(pr, now) {
  if (pr.merged_at) return { text: ["merged", ago(pr.merged_at, now)].filter(Boolean).join(" "), key: "merged", glyph: G.merged };
  if (pr.queued) return { text: "queued", key: "queued", glyph: G.queued };
  if (pr.draft) return { text: "draft", key: null, glyph: G.draft };
  return { text: "open", key: pr.ci === "fail" ? "ci_fail" : pr.ci === "pending" ? "ci_run" : "ci_pass", glyph: null };
}

function body(t, c, pr, o) {
  const col = (key, fallback) => (key && c?.[key]) || fallback || t.dim;
  const alpha = o.alpha;
  const glyph = (text, color, size = 12) => div().flex_none().w(14).font_family(o.font).text_size(size).text_color(color).child(text);
  const label = (s) => div().text_size(9.5).font_weight(600).text_color(alpha(t.dim, 0.9)).child(s.toUpperCase());
  const dim = (s, size = 11) => div().flex_none().text_size(size).text_color(t.dim).child(s);
  const line = (...kids) => { const r = h_flex().gap(6).items_center().min_w(0); for (const k of kids) if (k) r.child(k); return r; };

  const st = stateOf(pr, o.now);
  const stColor = col(st.key, t.dim);
  const age = ago(pr.created_at, o.now);
  const card = v_flex().id(`pr-card-body-${o.key}`).w(WIDTH).gap(10).p(PAD).rounded(10)
    .bg(t.raised ?? t.chrome).border_1().border_color(alpha(t.foreground, 0.1)).shadow_lg();

  // ---- header: state dot or glyph, title; then #N, state, author, age
  card.child(h_flex().gap(8).items_center().min_w(0)
    .child(st.glyph
      ? div().flex_none().w(12).font_family(o.font).text_size(13).text_color(stColor).child(st.glyph)
      : div().size(8).flex_none().rounded(4).bg(stColor))
    .child(clamp(div().flex_1().min_w(0).text_size(14).font_weight(650).text_color(t.foreground), 14, 2).child(pr.title ?? "")));
  card.child(h_flex().gap(8).items_center().min_w(0)
    .child(div().flex_none().text_size(11).font_weight(600).text_color(col("id", t.dim)).child(`#${pr.number}`))
    .child(h_flex().flex_none().items_center().px(7).h(18).rounded(9).bg(alpha(stColor, 0.14))
      .child(div().text_size(10.5).font_weight(600).text_color(stColor).child(st.text)))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(alpha(t.foreground, 0.7)).child(pr.author ?? ""))
    .when(Boolean(age), (el) => el.child(dim(age, 10.5))));

  // ---- checks, review and threads (open PRs only)
  if (!pr.merged_at) {
    const n = pr.ci_counts ?? {};
    const counts = [
      n.pass > 0 && [G.ci_pass, n.pass, col("ci_pass")],
      n.fail > 0 && [G.ci_fail, n.fail, col("ci_fail")],
      n.pending > 0 && [G.ci_pending, n.pending, col("ci_run")],
    ].filter(Boolean);
    const skipped = n.skipped > 0 ? `${n.skipped} skipped` : null;
    if (counts.length || skipped) {
      const row = h_flex().gap(10).items_center().min_w(0).child(label("Checks"));
      for (const [g, v, color] of counts) row.child(h_flex().gap(3).items_center().child(glyph(g, color, 11)).child(div().text_size(11).text_color(color).child(String(v))));
      if (skipped) row.child(dim(skipped));
      const failing = (pr.checks ?? []).filter((x) => x?.state === "fail" || x?.state === "pending");
      card.child(v_flex().gap(4).min_w(0).child(row)
        .children(failing.slice(0, 6).map((x) => line(
          glyph(x.state === "fail" ? G.ci_fail : G.ci_pending, x.state === "fail" ? col("ci_fail") : col("ci_run"), 10),
          div().flex_1().min_w(0).truncate().text_size(11).text_color(alpha(t.foreground, 0.75)).child(x.name ?? "")))));
    }
    const rv = { approved: ["Approved", G.approved, "approved"], changes: ["Changes requested", G.changes, "changes"], required: ["Review required", G.required, "review"] }[pr.review];
    const th = pr.threads ?? {};
    const parts = [
      rv && line(glyph(rv[1], col(rv[2]), 11), div().text_size(11).text_color(col(rv[2])).child(rv[0])),
      th.human > 0 && line(glyph(G.threads, col("human_threads"), 11), div().text_size(11).text_color(col("human_threads")).child(`${th.human} thread${th.human === 1 ? "" : "s"}`)),
      th.bot > 0 && line(glyph(G.bot_threads, col("bot_threads"), 11), div().text_size(11).text_color(col("bot_threads")).child(`${th.bot} bot`)),
      pr.conflict && line(glyph(G.conflict, col("conflict"), 11), div().text_size(11).text_color(col("conflict")).child("Conflicts")),
    ].filter(Boolean);
    if (parts.length) { const row = h_flex().gap(12).items_center().min_w(0).flex_wrap(); for (const p of parts) row.child(p); card.child(row); }
  }

  // ---- description and size
  const text = excerpt(pr.body, 280);
  if (text) card.child(clamp(div().text_size(12).text_color(alpha(t.foreground, 0.78)), 12, 5).child(text));
  const diff = diffLine(pr);
  if (diff) card.child(div().text_size(11).text_color(alpha(t.foreground, 0.7)).child(diff));

  // ---- reviewers
  const people = reviewerList(pr);
  if (people.length) {
    const look = { changes: [G.changes, "changes"], approved: [G.approved, "approved"], commented: [G.comment, null], pending: [G.required, "review"] };
    const row = h_flex().gap(10).items_center().min_w(0).flex_wrap();
    for (const p of people) {
      const [g, key] = look[p.state] ?? look.commented;
      const color = col(key, t.dim);
      row.child(h_flex().gap(3).items_center().child(glyph(g, color, 11)).child(div().text_size(11).text_color(alpha(t.foreground, p.state === "pending" ? 0.55 : 0.8)).child(p.login)));
    }
    card.child(v_flex().gap(4).min_w(0).child(label("Reviewers")).child(row));
  }

  // ---- latest review comment, as a bubble
  const cm = pr.comment;
  if (cm && cm.body) {
    const when = ago(cm.at, o.now);
    card.child(v_flex().gap(4).min_w(0)
      .child(line(div().text_size(11).font_weight(600).text_color(alpha(t.foreground, 0.8)).child(cm.author ?? ""), when && dim(when, 10.5)))
      .child(h_flex().gap(8).items_start().min_w(0).px(10).py(7).rounded(8)
        .bg(alpha(PROMPT, 0.22)).border_1().border_color(alpha(PROMPT, 0.32))
        .child(clamp(div().flex_1().min_w(0).text_size(12).text_color(t.foreground), 12, 4).child(excerpt(cm.body, 320)))));
  }

  // ---- divider and the agents working on the branch
  const linked = o.linked ?? [];
  if (linked.length) {
    card.child(div().h(1).bg(alpha(t.foreground, 0.08)));
    card.child(label("Agents"));
    linked.forEach((l, i) => {
      const color = l.status || t.dim;
      card.child(h_flex().id(`pr-card-agent-${o.key}-${i}`).gap(8).items_center().min_w(0).px(6).py(4).rounded(6).cursor_pointer()
        .hover((s) => s.bg(alpha(t.foreground, 0.07)))
        .on_click((_e, cx) => { cx.stop_propagation(); l.onClick?.(cx); })
        .child(div().size(7).flex_none().rounded(4).bg(color))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(l.label ?? ""))
        .when(Boolean(l.sub), (el) => el.child(div().flex_none().max_w(140).truncate().text_size(10.5).text_color(t.dim).child(l.sub))));
    });
  }
  return card;
}

/**
 * `trigger` (a PR's #N element) with its hover card beside it. The open state is the caller's
 * (hover.js): `open` draws the card, `armed` comes a frame later so the clip's width change is a
 * transition. opts: { key (unique per card), trigger, open, armed, now (ms), font (glyph font),
 * alpha(color, a), c (the PR palette: pull-requests COLOR_KEYS), linked: [{ label, sub, status
 * (color), onClick(cx) }], hover(part ("row"|"card"), hovered, cx) }. Missing data leaves its section out.
 */
export function prCard(t, c, pr, opts) {
  const { key, open, armed, hover } = opts;
  const trigger = opts.trigger.on_hover((hovered, cx) => hover("row", hovered, cx));
  const id = `pr-card-${key}`;
  if (!open) return Popup.new(id, trigger).anchor("left_center");
  const card = div().id(`${id}-clip`).flex_none().overflow_hidden().rounded(10)
    .w(armed ? WIDTH : 0).opacity(armed ? 1 : 0)
    .transition("width", UNROLL).transition("opacity", FADE)
    .on_hover((hovered, cx) => hover("card", hovered, cx))
    .child(body(t, c, pr, opts).flex_none());
  return Popup.new(id, trigger).anchor("left_center").content(card);
}
