// The hover card of a space's header (cards style), drawn like an agent's (render/peek-card.js):
// its number and name, a pill per agent status, its agents with their status and for how long,
// its branch's PR, its tabs without an agent, then a divider and where it is: branch (ahead/behind),
// folder, machine. The agents list shows only while the space is collapsed (expanded, the sidebar
// already lists them); the name, branch and folder copy on click.
// The open state is main.js's (this.hover, key `space:<id>`), as for the agent card.

import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { statusColor } from "../glyphs.js";
import { alpha, age, agentText } from "../cards-model.js";
import { statusSummary } from "../agent-model/status.js";
import { tilde } from "../agent-model/peek.js";
import { metaRow } from "./copy-row.js";

const WIDTH = 340;
const PAD = 14;
const MAX_AGENTS = 6;
const MAX_TABS = 6;
const UNROLL = { duration: 260, easing: "ease-out" };
const FADE = { duration: 140, easing: "ease-out" };
const MONO = "Nerdwand Mono";
const BRANCH = "\u{E725}"; // nf-dev-git_branch
const FOLDER = "\u{F07B}"; // nf-fa-folder
const MACHINE = "\u{F0379}"; // nf-md-monitor
const PR = "\u{F407}"; // nf-oct-git_pull_request
const MERGED = "\u{EBAB}";
const TREE = "\u{F1BB}"; // nf-fa-tree: a worktree
const COPY = "\u{F018F}"; // nf-md-content_copy
const TERMINAL = "\u{F489}"; // nf-oct-terminal

// A program's icon from the app's program table: a one-color glyph or a picture.
const programIcon = (p, size, color) => !p?.icon ? null
  : p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();

const section = (label, t) => div().text_size(9.5).font_weight(600).text_color(alpha(t.dim, 0.9)).child(label.toUpperCase());

function body(t, cfg, n, i) {
  const accent = (i.sub ? cfg.colors.worktree_index_active : null) || cfg.colors.index_focused || t.accent;
  const branch = n.git?.branch ?? n.branch ?? null;
  const folder = tilde(n.folder, i.home);
  const summary = statusSummary(n.agents);

  const card = v_flex().id(`cards-space-peek-body-${n.id}`).w(WIDTH).gap(10).p(PAD).rounded(10)
    .bg(t.raised ?? t.chrome).border_1().border_color(alpha(t.foreground, 0.1)).shadow_lg();

  // ---- number tile and name
  card.child(h_flex().gap(9).items_center().min_w(0)
    .child(div().flex_none().size(24).rounded(6).flex().items_center().justify_center()
      .bg(alpha(accent, 0.16)).border_1().border_color(alpha(accent, 0.3))
      .font_family(MONO).text_size(12).font_weight(700).text_color(accent).child(i.jump != null ? String(i.jump) : i.sub ? TREE : "·"))
    // The name copies on click; hovered, it lights and its copy mark shows (copy-row.js's trick).
    .child(h_flex().id(`cards-space-peek-name-${n.id}`).flex_1().min_w(0).gap(6).items_center().mx(-5).px(5).py(2).rounded(6)
      .cursor_pointer().text_color(alpha(t.dim, 0)).hover((st) => st.bg(alpha(t.foreground, 0.06)).text_color(t.dim))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); i.copy?.(n.name, cx); })
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(14).font_weight(650).text_color(t.foreground).child(n.name))
        .when(Boolean(i.parent), (el) => el.child(div().truncate().text_size(10.5).text_color(t.dim).child(`worktree of ${i.parent}`))))
      .child(div().flex_none().font_family(MONO).text_size(11).child(COPY)))
    .when(Boolean(i.newAgent), (el) => el.child(newAgentButton(t, cfg, n, i))));

  // ---- a pill per status, most urgent first
  if (summary.length) {
    card.child(h_flex().gap(6).items_center().flex_wrap().children(summary.map(({ status, count }) => {
      const color = statusColor(t, cfg.colors, status) || t.dim;
      return h_flex().flex_none().gap(5).items_center().px(7).h(18).rounded(9).bg(alpha(color, 0.14))
        .child(div().size(6).rounded(3).bg(color))
        .child(div().text_size(10.5).font_weight(600).text_color(color).child(`${count} ${status ?? "unknown"}`));
    })));
  }

  // ---- its agents, while collapsed (expanded, the sidebar lists them under the header)
  if (n.agents.length && !n.expanded) {
    const shown = n.agents.slice(0, MAX_AGENTS);
    const list = v_flex().gap(2).min_w(0).p(4).rounded(8).bg(alpha(t.foreground, 0.035)).border_1().border_color(alpha(t.foreground, 0.05));
    for (const a of shown) {
      const color = statusColor(t, cfg.colors, a.status) || t.dim;
      const { name, detail } = agentText(a, i.programOf(a.address));
      const since = age(a.since, i.now);
      list.child(h_flex().h(22).gap(7).items_center().min_w(0).px(6).rounded(5)
        .when(a.focused, (el) => el.bg(alpha(accent, 0.1)))
        .child(div().size(7).flex_none().rounded(4).bg(color))
        .child(div().flex_initial().min_w(0).truncate().text_size(12).text_color(t.foreground).when(a.focused, (el) => el.font_weight(600)).child(name))
        .when(Boolean(detail), (el) => el.child(div().flex_initial().min_w(0).truncate().text_size(11).text_color(t.dim).child(detail)))
        .child(div().flex_1())
        .when(Boolean(since), (el) => el.child(div().flex_none().font_family(MONO).text_size(10.5).text_color(t.dim).child(since))));
    }
    if (n.agents.length > shown.length) {
      list.child(div().px(6).text_size(10.5).text_color(t.dim).child(`+${n.agents.length - shown.length} more`));
    }
    card.child(v_flex().gap(5).min_w(0).child(section(`Agents · ${n.agents.length}`, t)).child(list));
  }

  // ---- its branch's pull request
  const pr = i.pr;
  if (pr) {
    const merged = Boolean(pr.merged_at);
    const color = merged ? cfg.colors.pr_merged || t.ansi13 || t.accent : pr.draft ? t.dim : t.idle;
    card.child(h_flex().gap(8).items_start().min_w(0).px(10).py(7).rounded(8)
      .bg(alpha(color, 0.12)).border_1().border_color(alpha(color, 0.25))
      .child(div().flex_none().font_family(MONO).text_size(12).line_height(`${12 * 1.4}px`).text_color(color).child(merged ? MERGED : PR))
      .child(div().flex_none().font_family(MONO).text_size(11.5).line_height(`${12 * 1.4}px`).font_weight(600).text_color(color).child(`#${pr.number}`))
      .when(Boolean(pr.title), (el) => el.child(div().flex_1().min_w(0).whitespace_normal().line_height(`${12 * 1.4}px`).max_h(12 * 1.4 * 2).overflow_hidden()
        .text_size(12).text_color(alpha(t.foreground, 0.85)).child(pr.title))));
  }

  // ---- its tabs without an agent (shells, editors, tools): the sidebar never lists them
  const tabs = i.tabs ?? [];
  if (tabs.length) {
    const list = v_flex().gap(2).min_w(0).p(4).rounded(8).bg(alpha(t.foreground, 0.035)).border_1().border_color(alpha(t.foreground, 0.05));
    for (const tab of tabs.slice(0, MAX_TABS)) list.child(tabRow(t, accent, n, tab, i));
    if (tabs.length > MAX_TABS) list.child(div().px(6).text_size(10.5).text_color(t.dim).child(`+${tabs.length - MAX_TABS} more`));
    card.child(v_flex().gap(5).min_w(0).child(section(`Tabs · ${tabs.length}`, t)).child(list));
  }

  // ---- divider and where it is
  const g = n.git;
  const drift = [
    g?.ahead > 0 && div().flex_none().font_family(MONO).text_size(10.5).text_color(t.idle).child(`↑${g.ahead}`),
    g?.behind > 0 && div().flex_none().font_family(MONO).text_size(10.5).text_color(t.blocked).child(`↓${g.behind}`),
  ].filter(Boolean);
  if (branch || folder || n.machine) {
    card.child(div().h(1).bg(alpha(t.foreground, 0.08)))
      .child(v_flex().gap(1).min_w(0)
        .when(Boolean(branch), (el) => el.child(metaRow(t, { id: `cards-space-peek-branch-${n.id}`, glyph: BRANCH, text: branch, extra: drift, copy: i.copy })))
        .when(Boolean(folder), (el) => el.child(metaRow(t, { id: `cards-space-peek-folder-${n.id}`, glyph: FOLDER, text: folder, value: n.folder, copy: i.copy })))
        .when(Boolean(n.machine), (el) => el.child(metaRow(t, { id: `cards-space-peek-machine-${n.id}`, glyph: MACHINE, text: n.machine }))));
  }
  return card;
}

/** "+ New agent": a new tab in this space running on_new_space (main.js newAgent), as the header's +.
 *  In the sidebar's own blues: the focused row's navy, the active space's border, the focused agent's title. */
function newAgentButton(t, cfg, n, i) {
  const agent = !n.machine && /^New agent/.test(i.newAgentTip ?? "");
  const c = cfg.colors ?? {};
  const fill = c.focused_row || alpha(t.accent, 0.2);
  const edge = c.active_border || alpha(t.accent, 0.5);
  const text = c.agent_title_focused || t.accent;
  return h_flex().id(`cards-space-peek-new-${n.id}`).flex_none().gap(4).items_center().h(22).px(8).rounded(6).cursor_pointer()
    .bg(fill).border_1().border_color(edge)
    .hover((st) => st.bg(c.header ? alpha(c.header, 0.6) : alpha(t.accent, 0.3)).border_color(text))
    .tooltip(n.machine ? "New tab" : i.newAgentTip || "New tab")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => { cx.stop_propagation(); i.newAgent(e, cx); })
    .child(div().font_family(MONO).text_size(12).font_weight(700).text_color(text).child("+"))
    .child(div().text_size(11).font_weight(600).text_color(text).child(agent ? "New agent" : "New tab"));
}

/** A tab without an agent: its number, its first program's icon, its name (else what its panes
 *  show), the other programs in it, and its folder; a click shows it. */
function tabRow(t, accent, n, tab, i) {
  const [first, ...rest] = tab.panes;
  const label = tab.name || first?.title || first?.program?.name || `Tab ${tab.index}`;
  const others = [tab.name && first?.program?.name, ...rest.map((p) => p.program?.name)].filter(Boolean);
  const same = (x) => String(x).toLowerCase() === String(label).toLowerCase();
  const detail = [...new Set(others)].filter((x) => !same(x)).join(" · ");
  const folder = tilde(first?.cwd, i.home);
  return h_flex().id(`cards-space-peek-tab-${tab.id}`).h(22).gap(7).items_center().min_w(0).px(6).rounded(5).cursor_pointer()
    .when(tab.active && n.active, (el) => el.bg(alpha(accent, 0.1)))
    .hover((st) => st.bg(alpha(t.foreground, 0.06)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); i.selectTab?.(tab.id, cx); })
    .child(div().flex_none().w(10).font_family(MONO).text_size(10.5).text_color(t.dim).child(String(tab.index)))
    .child(programIcon(first?.program, 13, t.muted) ?? div().flex_none().w(13).font_family(MONO).text_size(12).text_color(t.muted).child(TERMINAL))
    .child(div().flex_initial().min_w(0).truncate().text_size(12).text_color(t.foreground).when(tab.active && n.active, (el) => el.font_weight(600)).child(label))
    .when(Boolean(detail), (el) => el.child(div().flex_initial().min_w(0).truncate().text_size(11).text_color(t.dim).child(detail)))
    .child(div().flex_1())
    .when(Boolean(folder), (el) => el.child(div().flex_none().max_w(110).truncate().font_family(MONO).text_size(10.5).text_color(t.dim).child(folder)));
}

/**
 * `header` (a space card's header band) with the space's hover card beside it. `info()`:
 * { jump, sub, parent, pr, home, now, programOf, armed, tabs, copy(text, cx), selectTab(id, cx), newAgent(e, cx), newAgentTip }, asked for only while open. `hover(part,
 * hovered, cx)`: the header ("row") or the card ("card") gained or lost the pointer.
 */
export function spacePeek(t, cfg, n, header, { info, open, hover }) {
  const trigger = header.on_hover((hovered, cx) => hover("row", hovered, cx));
  if (!open) return Popup.new(`cards-space-peek-${n.id}`, trigger).anchor("left_center");
  const i = info();
  const card = div().id(`cards-space-peek-clip-${n.id}`).flex_none().overflow_hidden().rounded(10)
    .w(i.armed ? WIDTH : 0).opacity(i.armed ? 1 : 0)
    .transition("width", UNROLL).transition("opacity", FADE)
    .on_hover((hovered, cx) => hover("card", hovered, cx))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // a press on the card is not a press on the row under it
    .child(body(t, cfg, n, i).flex_none());
  return Popup.new(`cards-space-peek-${n.id}`, trigger).anchor("left_center").content(card);
}
