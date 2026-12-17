// The hover card of a pull request (tree-sidebar's cards and the pull-requests panel): title and
// state, #N, author, diff size and age, the agents working on its branch; then one status line
// (checks, review, unresolved threads per reviewer, conflicts) whose checks and threads open a side
// popup with their details; and the description's excerpt. Copied byte-identically into
// pull-requests/ (pull-requests/test/pr-card-sync.test.js keeps the copies equal), so it imports
// nothing mod-specific: colors, `alpha` and the glyph font come in through the arguments.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { excerpt, ago, diffLine, titleWords, prState, threadGroups, reviewerList } from "./agent-model/pr-peek.js";

/** Where a ticket key in a PR title links: the Jira of the PR authors here (ticketBase overrides it). */
const TICKET_BASE = "https://getdrift.atlassian.net/browse/";

const WIDTH = 380;
const SIDE = 340; // the side popup's width
const MAX_SIDE_ITEMS = 8;
const PULSE = { from: 0.35, to: 1, period: 1200 }; // running checks breathe, as the sidebar's token
const ICON_W = 14; // the column of the left icons: agents' marks, the status line's first, the description's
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
  ci_pending: "\u{F4A0}", // nf-oct-checklist, as the sidebar's PR token
  draft: "\u{25CC}",
  queued: "\u{F4DB}",
  merged: "\u{EBAB}",
  closed: "\u{EBDA}",
  comment: "\u{F0E5}",
  description: "\u{F0219}", // nf-md-file_document
};

// At most `lines` lines of wrapped text (a max height cuts the rest).
const clamp = (el, size, lines) => el.whitespace_normal().line_height(`${size * 1.4}px`).max_h(size * 1.4 * lines).overflow_hidden();

/** The state's word, glyph (none: a dot) and color: open green, queued orange, merged purple,
 *  closed red, draft gray. */
function stateOf(pr, now, t, c) {
  const s = prState(pr);
  const green = c?.ci_pass || t.idle, red = c?.ci_fail || t.blocked;
  switch (s) {
    case "merged": return { text: ["merged", ago(pr.merged_at, now)].filter(Boolean).join(" "), glyph: G.merged, color: c?.merged || t.ansi13 || t.accent };
    case "closed": return { text: "closed", glyph: G.closed, color: red };
    case "queued": return { text: "queued", glyph: G.queued, color: c?.queued || t.ansi11 || t.working };
    case "draft": return { text: "draft", glyph: G.draft, color: t.dim };
    default: return { text: "open", glyph: null, color: green };
  }
}

// A link inside the card: opens `url`, without the click reaching the row under the card.
const linkTo = (el, url, t, alpha) => el.cursor_pointer().rounded(3)
  .hover((s) => s.bg(alpha(t.foreground, 0.08)))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); cx.open_url(url); });

// The card's shared pieces: palette lookups and small builders.
function kit(t, c, o) {
  const alpha = o.alpha;
  const col = (key, fallback) => (key && c?.[key]) || fallback || t.dim;
  return {
    alpha, col,
    glyph: (text, color, size = 12) => div().flex_none().w(14).font_family(o.font).text_size(size).text_color(color).child(text),
    label: (s) => div().text_size(9.5).font_weight(600).text_color(alpha(t.dim, 0.9)).child(s.toUpperCase()),
    dim: (s, size = 11) => div().flex_none().text_size(size).text_color(t.dim).child(s),
    line: (...kids) => { const r = h_flex().gap(6).items_center().min_w(0); for (const k of kids) if (k) r.child(k); return r; },
    divider: () => div().h(1).bg(alpha(t.foreground, 0.08)),
    surface: (id, w) => v_flex().id(id).w(w).gap(10).p(PAD).rounded(10)
      .bg(t.raised ?? t.chrome).border_1().border_color(alpha(t.foreground, 0.1)).shadow_lg(),
  };
}

// A spot of the card that opens the side popup `name` while the pointer rests on it.
const spot = (el, name, o) => el.on_hover((hovered, cx) => o.hoverDetail?.(name, "spot", hovered, cx));

function body(t, c, pr, o) {
  const k = kit(t, c, o);
  const { alpha, col, glyph, dim, line } = k;
  const st = stateOf(pr, o.now, t, c);
  const stColor = st.color;
  const age = ago(pr.created_at, o.now);
  const checksUrl = pr.url ? `${pr.url}/checks` : null;
  const card = k.surface(`pr-card-body-${o.key}`, WIDTH);

  // ---- the state's dot or glyph and the title (its ticket keys link to Jira)
  const words = h_flex().flex_1().min_w(0).flex_wrap().gap_x(4).max_h(14 * 1.4 * 2).overflow_hidden()
    .text_size(14).line_height(`${14 * 1.4}px`).font_weight(650).text_color(t.foreground);
  titleWords(pr.title).forEach((w, i) => {
    const word = div().id(`pr-card-word-${o.key}-${i}`).flex_none().child(w.text);
    words.child(w.ticket ? linkTo(word.text_color(t.accent).underline(), (o.ticketBase ?? TICKET_BASE) + w.ticket, t, alpha) : word);
  });
  card.child(h_flex().gap(8).items_start().min_w(0)
    .child(st.glyph
      ? div().flex_none().w(12).font_family(o.font).text_size(13).line_height(`${14 * 1.4}px`).text_color(stColor).child(st.glyph)
      : div().flex_none().h(14 * 1.4).flex().items_center().child(div().size(8).rounded(4).bg(stColor)))
    .child(words));

  // ---- #N (opens the PR), the state, author, diff size and age
  const num = div().id(`pr-card-num-${o.key}`).flex_none().px(3).text_size(11).font_weight(600).text_color(col("id", t.dim)).child(`#${pr.number}`);
  const diff = diffLine(pr);
  card.child(h_flex().gap(8).items_center().min_w(0)
    .child(pr.url ? linkTo(num, pr.url, t, alpha) : num)
    .child(h_flex().flex_none().items_center().px(7).h(18).rounded(9).bg(alpha(stColor, 0.14))
      .child(div().text_size(10.5).font_weight(600).text_color(stColor).child(st.text)))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(alpha(t.foreground, 0.7)).child(pr.author ?? ""))
    .when(Boolean(diff), (el) => el.child(div().flex_none().text_size(10.5).text_color(alpha(t.foreground, 0.6)).child(diff)))
    .when(Boolean(age), (el) => el.child(dim(age, 10.5))));

  // ---- the agents working on the branch
  const linked = o.linked ?? [];
  if (linked.length) {
    const list = v_flex().gap(1).min_w(0).child(k.label("Agents"));
    linked.forEach((l, i) => {
      const color = l.status || t.dim;
      // As tree-sidebar's agent rows: the mark in its column at 6px, 7px to the name.
      list.child(h_flex().id(`pr-card-agent-${o.key}-${i}`).h(26).gap(7).items_center().min_w(0).pl(6).pr(6).rounded(6).cursor_pointer()
        .hover((s) => s.bg(alpha(t.foreground, 0.07)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); l.onClick?.(cx); })
        .child(h_flex().flex_none().w(ICON_W).justify_center().child(l.mark ?? div().size(7).rounded(4).bg(color)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(l.label ?? ""))
        .when(Boolean(l.sub), (el) => el.child(div().flex_none().max_w(140).truncate().text_size(10.5).text_color(t.dim).child(l.sub))));
    });
    card.child(list);
  }

  // ---- one status line (open PRs only): checks, review, threads per reviewer, conflicts
  if (!pr.merged_at) {
    const parts = [];
    const n = pr.ci_counts ?? {};
    const counts = [
      n.pass > 0 && [G.ci_pass, n.pass, col("ci_pass")],
      n.fail > 0 && [G.ci_fail, n.fail, col("ci_fail")],
      n.pending > 0 && [G.ci_pending, n.pending, col("ci_run")],
    ].filter(Boolean);
    if (counts.length || n.skipped > 0) {
      // The checks open the PR's checks page; resting on them shows the failing and running ones.
      const row = h_flex().id(`pr-card-checks-${o.key}`).flex_none().gap(8).items_center().px(3);
      for (const [g, v, color] of counts) {
        const icon = g === G.ci_pass && o.checkIcon
          ? h_flex().flex_none().w(14).justify_center().child(svg(o.checkIcon).size(11).text_color(color))
          : glyph(g, color, 11).when(g === G.ci_pending, (x) => x.loop("opacity", PULSE));
        row.child(h_flex().gap(3).items_center().child(icon).child(div().text_size(11).text_color(color).child(String(v))));
      }
      if (!counts.length) row.child(dim(`${n.skipped} skipped`));
      parts.push(spot(checksUrl ? linkTo(row, checksUrl, t, alpha) : row, "checks", o));
    }
    const rv = { approved: ["Approved", G.approved, "approved"], changes: ["Changes", G.changes, "changes"], required: ["Review", G.required, "review"] }[pr.review];
    // Changes requested: by whom (their latest review), else the word.
    const blockers = pr.review === "changes" ? reviewerList(pr).filter((r) => r.state === "changes").map((r) => r.login) : [];
    if (rv && blockers.length) parts.push(line(glyph(rv[1], col(rv[2]), 11), div().min_w(0).max_w(150).truncate().text_size(11).text_color(col(rv[2])).child(blockers.join(", "))).flex_shrink(1));
    else if (rv) parts.push(line(glyph(rv[1], col(rv[2]), 11), div().text_size(11).text_color(col(rv[2])).child(rv[0])).flex_none());
    if (pr.conflict) parts.push(line(glyph(G.conflict, col("conflict"), 11), div().text_size(11).text_color(col("conflict")).child("Conflicts")));
    const groups = threadGroups(pr);
    if (groups) {
      // Each reviewer's unresolved threads; resting on one shows them, a press opens the first.
      groups.forEach((g, i) => {
        const color = col(g.bot ? "bot_threads" : "human_threads");
        const chip = h_flex().id(`pr-card-threads-${o.key}-${i}`).flex_shrink(1).min_w(0).gap(3).items_center().px(3)
          .child(glyph(g.bot ? G.bot_threads : G.threads, color, 11))
          .child(div().min_w(0).max_w(90).truncate().text_size(11).text_color(alpha(t.foreground, 0.8)).child(g.who))
          .child(div().text_size(11).font_weight(600).text_color(color).child(String(g.items.length)));
        const url = g.items[0]?.url || pr.url;
        parts.push(spot(url ? linkTo(chip, url, t, alpha) : chip, `threads:${g.who}`, o));
      });
    } else {
      const th = pr.threads ?? {};
      if (th.human > 0) parts.push(line(glyph(G.threads, col("human_threads"), 11), div().text_size(11).text_color(col("human_threads")).child(`${th.human} thread${th.human === 1 ? "" : "s"}`)));
      if (th.bot > 0) parts.push(line(glyph(G.bot_threads, col("bot_threads"), 11), div().text_size(11).text_color(col("bot_threads")).child(`${th.bot} bot`)));
    }

    if (parts.length) {
      card.child(k.divider());
      // One line: the checks and the review keep their size, names shrink, the rest is cut.
      const row = h_flex().gap(10).items_center().min_w(0).overflow_hidden().pl(3);
      for (const p of parts) row.child(p);
      card.child(row);
    }
  }

  // ---- the description, in a tinted box with an icon, as the agent card's recap
  const text = excerpt(pr.body, 280);
  if (text) {
    card.child(h_flex().gap(7).items_start().min_w(0).pl(6).pr(8).py(8).rounded(6).bg(alpha(t.accent, 0.07))
      .child(div().flex_none().w(ICON_W).flex().justify_center().font_family(o.font).text_size(12).line_height(`${11.5 * 1.4}px`).text_color(alpha(t.accent, 0.8)).child(G.description))
      .child(clamp(div().flex_1().min_w(0).italic().text_size(11.5).text_color(alpha(t.foreground, 0.65)), 11.5, 5).child(text)));
  }
  return card;
}

// The side popup `name` ("checks" or "threads:<who>"), or null when it has nothing to show.
function side(t, c, pr, o, name) {
  const k = kit(t, c, o);
  const { alpha, col, glyph, dim, line } = k;
  const panel = k.surface(`pr-card-side-${o.key}`, SIDE).gap(8)
    .on_hover((hovered, cx) => o.hoverDetail?.(name, "panel", hovered, cx));
  const more = (n) => n > MAX_SIDE_ITEMS && dim(`${n - MAX_SIDE_ITEMS} more`, 10.5);
  if (name === "checks") {
    const n = pr.ci_counts ?? {};
    const checksUrl = pr.url ? `${pr.url}/checks` : null;
    const failing = (pr.checks ?? []).filter((x) => x?.state === "fail" || x?.state === "pending");
    const summary = [n.pass > 0 && `${n.pass} passed`, n.fail > 0 && `${n.fail} failed`, n.pending > 0 && `${n.pending} running`, n.skipped > 0 && `${n.skipped} skipped`].filter(Boolean).join(" · ");
    panel.child(line(k.label("Checks"), div().flex_1(), summary && dim(summary, 10.5)));
    if (!failing.length) panel.child(div().text_size(11).text_color(alpha(t.foreground, 0.7)).child(n.pending > 0 ? "Running…" : "Nothing failing"));
    failing.slice(0, MAX_SIDE_ITEMS).forEach((x, i) => {
      const fail = x.state === "fail";
      const el = line(
        glyph(fail ? G.ci_fail : G.ci_pending, fail ? col("ci_fail") : col("ci_run"), 10).when(!fail, (x) => x.loop("opacity", PULSE)),
        div().flex_1().min_w(0).truncate().text_size(11).text_color(alpha(t.foreground, 0.8)).child(x.name ?? ""),
        dim(fail ? "failed" : "running", 10.5)).id(`pr-card-check-${o.key}-${i}`).px(3).py(2);
      const url = x.url || checksUrl;
      panel.child(url ? linkTo(el, url, t, alpha) : el);
    });
    const m = more(failing.length);
    if (m) panel.child(m);
    return panel;
  }
  const who = name.startsWith("threads:") ? name.slice(8) : null;
  const g = (threadGroups(pr) ?? []).find((x) => x.who === who);
  if (!g) return null;
  panel.child(line(k.label(g.bot ? "Bots" : g.who), div().flex_1(), dim(`${g.items.length} unresolved`, 10.5)));
  g.items.slice(0, MAX_SIDE_ITEMS).forEach((u, i) => {
    const when = ago(u.at, o.now);
    const file = u.path ? u.path.split("/").slice(-2).join("/") : null;
    const head = line(
      g.bot && div().flex_none().text_size(11).font_weight(600).text_color(alpha(t.foreground, 0.8)).child(u.author ?? ""),
      div().flex_1().min_w(0).truncate().text_size(10.5).text_color(alpha(t.foreground, 0.6)).child(file ?? ""),
      u.replies > 0 && dim(`${u.replies} repl${u.replies === 1 ? "y" : "ies"}`, 10.5),
      when && dim(when, 10.5));
    const el = v_flex().id(`pr-card-thread-${o.key}-${i}`).gap(4).min_w(0).p(4).child(head)
      .child(h_flex().min_w(0).px(10).py(6).rounded(8).bg(alpha(PROMPT, 0.22)).border_1().border_color(alpha(PROMPT, 0.32))
        .child(clamp(div().flex_1().min_w(0).text_size(11.5).text_color(t.foreground), 11.5, 4).child(excerpt(u.body, 320))));
    panel.child(u.url ? linkTo(el, u.url, t, alpha) : el);
  });
  const m = more(g.items.length);
  if (m) panel.child(m);
  return panel;
}

/**
 * `trigger` (a PR's #N element) with its hover card beside it. The open state is the caller's
 * (hover.js): `open` draws the card, `armed` comes a frame later so the clip's width change is a
 * transition. opts: { key (unique per card), trigger, open, armed, now (ms), font (glyph font),
 * alpha(color, a), checkIcon (svg path of the passing-checks icon), ticketBase (Jira browse URL),
 * c (the PR palette: pull-requests COLOR_KEYS), linked: [{ label, sub, status
 * (color), mark (the agent's status icon; else a dot in `status`), onClick(cx) }], hover(part ("row"|"card"), hovered, cx), detail (the open side popup's
 * name), detailArmed (a frame after it opened), hoverDetail(name, part ("spot"|"panel"), hovered, cx) }. Missing data leaves its section out.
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
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // a press on the card is not a press on the row under it
    .child(body(t, c, pr, opts).flex_none());
  // The side popup sits beside the card, top-aligned, and unrolls from the card's edge the way the
  // card does from its trigger. Not a popup of its own: a nested popup counted in the card's
  // measured size, so the card moved (flickered) while the side unrolled. Placed absolutely, it
  // adds nothing to the size the card's popup measures and clamps to the window.
  const panel = armed && opts.detail ? side(t, c, pr, opts, opts.detail) : null;
  const detailArmed = Boolean(opts.detailArmed);
  const content = div().id(`${id}-frame`).relative().flex_none().child(card)
    .when(Boolean(panel), (el) => el.child(div().id(`${id}-side-clip`).absolute().top(0).left(WIDTH + 6)
      .overflow_hidden().rounded(10)
      .w(detailArmed ? SIDE : 0).opacity(detailArmed ? 1 : 0)
      .transition("width", UNROLL).transition("opacity", FADE)
      .child(panel.flex_none())));
  return Popup.new(id, trigger).anchor("left_center").content(content);
}
