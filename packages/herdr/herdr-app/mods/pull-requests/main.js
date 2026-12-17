// Pull requests: repos' open and recently merged PRs of the spaces' GitHub remotes.
// One window polls GitHub (the holder of the lease in the doc `herdr.pull-requests`);
// every window follows the doc and draws it. Look follows the fork's
// src/client/shell/pull_request_sidebar.rs.
import { View, div, svg } from "gpui-kit";
import * as herdr from "herdr";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, agents, theme, props, exec, window, notify, checking, run, shared, setShared, layout, settings, openOverlay } from "herdr";
import { makeDoc } from "./agent-model/hc-doc.js";
import { guardDoc } from "./doc-guard.js";
import { makePoller, pollIntervalMs, slugFromRemote } from "./agent-model/pr-poller.js";
import { fitHeight } from "./agent-model/pull-requests.js";
import { DOCS, pick } from "./agent-model/docs.js";
import { makeHover, keyDismiss } from "./hover.js";
import { statusMark, STATUS_LOOK_KEY } from "./status-mark.js";
import { prCard } from "./pr-card.js";
import { statusGlyphs, checkGlyph, hasChecks, GLYPHS, COLOR_KEYS } from "./glyphs.js";

// The poller writes herdr.pull-requests. Until its first poll lands, the panel shows the frozen legacy
// ofir.pull-requests (agent-model/docs.js pick); the legacy lease is ignored.
const DOC_NAME = DOCS.pullRequests.name;
async function readDoc(doc) {
  const current = await doc.get(DOC_NAME);
  return pick(current, current.version > 0 ? null : await doc.get(DOCS.pullRequests.legacy)).value;
}

// Theme key each color defaults to (fork palette: red, green, blue, yellow, peach, mauve, overlay1).
const DEFAULT_COLOR = {
  conflict: "ansi1", approved: "ansi2", changes: "ansi1", review: "ansi4", human_threads: "ansi3",
  bot_threads: "ansi3", ci_pass: "ansi2", ci_fail: "ansi1", ci_run: "ansi11", queued: "ansi11",
  merged: "ansi5", id: "dim", header: "dim",
};
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

// Prop values with defaults applied (poll_seconds, merged_hours, user, gh, repos, lease_ms, colors).
export function config(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  const hours = Number(p.merged_hours);
  return {
    poll_seconds: pollIntervalMs(p) / 1000,
    merged_hours: Number.isFinite(hours) && hours >= 0 ? hours : 5,
    user: typeof p.user === "string" && p.user ? p.user : "@me",
    gh: typeof p.gh === "string" && p.gh ? p.gh : "gh",
    repos: Array.isArray(p.repos) ? p.repos : null,
    lease_ms: Number(p.lease_ms) > 0 ? Number(p.lease_ms) : undefined,
    glyph_font: typeof p.glyph_font === "string" && p.glyph_font ? p.glyph_font : "JetBrainsMono Nerd Font",
    colors: p.colors && typeof p.colors === "object" ? p.colors : {},
    node: typeof p.node === "string" && p.node ? p.node : "pull-requests",
  };
}

function palette(cfg, t) {
  const out = {};
  for (const key of COLOR_KEYS) {
    const own = cfg.colors[key];
    out[key] = typeof own === "string" && HEX.test(own) ? own : t[DEFAULT_COLOR[key]] ?? t.dim;
  }
  return out;
}

// Collapsed, the panel's layout block (the `node` prop) shrinks to its header, so the
// list above it gets the room. Shared, so every window and the next start agree.
const COLLAPSED = "pull-requests.collapsed";
const HEADER_PX = 32; // the 31px header and the 1px top border
const isCollapsed = () => shared(COLLAPSED) === true;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// "#rrggbb" with alpha a (0..1) as "#rrggbbaa"; other colors unchanged.
function alpha(color, a) {
  const m = typeof color === "string" ? /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(color.trim()) : null;
  if (!m) return color;
  return "#" + m[1] + Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, "0");
}

// An agent's status mark, drawn by tree-sidebar's own code (status-mark.js) in tree-sidebar's
// look (its colors and check size, published as STATUS_LOOK_KEY; the theme's without it).
function agentMark(t, a) {
  const look = shared(STATUS_LOOK_KEY);
  const color = look?.colors?.[a.status] || t[a.status] || t.unknown || t.dim;
  const check = Number(look?.check) > 0 ? Number(look.check) : 12;
  return statusMark({ status: a.status, color, dim: t.dim, alpha, size: 11, key: `pr-card-${a.address}`, check });
}

const PULSE = { from: 0.35, to: 1, period: 1200 }; // tree-sidebar's running-checks pulse

const repoUrl = (slug) => "https://github.com/" + slug + "/pulls";

export default class PullRequests extends View {
  init(_props, cx) {
    this.value = null; // the doc, as last read
    this.open = new Set(); // PR urls whose checks are listed (not persisted)
    this.scroll = ScrollHandle.new();
    this.hover = makeHover({ sleep: (ms, cx) => cx.sleep(ms), onEnter: (cx) => this.keyDismiss.arm(cx) });
    // Any key press closes the open card (host call nextKeyPress, absent on an older app): asked for when the pointer enters a row.
    this.keyDismiss = keyDismiss({ nextKey: () => herdr.nextKeyPress?.(), close: () => this.hover.close(), open: () => Boolean(this.hover.shown) });
    this.me = "pr-" + Math.random().toString(36).slice(2, 10);
    if (checking()) return;
    this.doc = makeDoc({ exec });
    // A document written by a newer version is left alone: the poller's writes are skipped, logged once.
    let refused = false;
    const guarded = guardDoc(this.doc, (name, v) => {
      if (!refused) { refused = true; console.warn(`pull-requests: ${name} has v ${v}, newer than this mod knows: not writing it`); }
    }, { knownKeys: ["v", "lease", "polled_at", "rate", "error", "repos", "details_full_at"] });
    this.poller = makePoller({ exec, doc: guarded, now: () => Date.now() });
    cx.spawn((cx) => this.pollLoop(cx));
    cx.spawn((cx) => this.followLoop(cx));
  }

  async reload(cx) {
    try {
      const value = await readDoc(this.doc);
      this.value = value;
      cx.notify();
    } catch (_) {
      // The doc is unreachable: keep what is shown.
    }
  }

  // This window polls only while it holds the lease; the poller decides each cycle.
  async pollLoop(cx) {
    for (;;) {
      let delay = 5000;
            if (window()?.visible !== false) {
        delay = 30000;
        try {
          const r = await this.poller.cycle({
            me: this.me,
            spaces: spaces().map((s) => ({ folder: s.folder, machine: s.machine })),
            props: config(props()),
          });
          delay = r.delayMs;
          for (const e of r.events) {
            if (e.kind === "gh-missing") notify({ title: "Pull requests", body: e.message, level: "warning" });
          }
          if (r.value) {
            this.value = r.value;
            cx.notify();
          }
        } catch (e) {
          this.fault = String((e && e.stack) || e);
          cx.notify();
        }
      }
      await cx.sleep(delay);
    }
  }

  // Redraws on every change of the doc, so windows that do not poll stay current.
  async followLoop(cx) {
    await this.reload(cx);
    for (;;) {
      const started = Date.now();
      const change = await this.doc.follow(DOC_NAME);
      if (change) await this.reload(cx);
      else if (Date.now() - started < 3000) await cx.sleep(5000);
    }
  }

  // Sizes the layout block to match the shared state (set here or in another window).
  // Open, the block is at most as tall as its content (measured in `contentH`, logical px):
  // dragging it taller springs back, and it follows the content as PRs come and go.
  fit(node) {
    const collapsed = isCollapsed();
    if (checking()) return;
    let args = null;
    if (collapsed) {
      if (this.fitted !== true) args = { id: node, px: HEADER_PX };
      this.fitted = true;
      this.lastFit = HEADER_PX; // opening again fits the content
    } else {
      this.fitted = false;
      if (!(this.contentH > 0)) return;
      const zoom = settings()?.zoom || 1;
      const want = Math.ceil((HEADER_PX + this.contentH) / zoom);
      const px = fitHeight(find(layout(), node)?.size, want, this.lastFit);
      // Only a block dragged smaller than its content scrolls, and only then shows its scrollbar.
      const now = find(layout(), node)?.size?.px;
      this.overflow = px === null && typeof now === "number" && now < want;
      if (find(layout(), node)?.size?.px === want) this.lastFit = want;
      if (px !== null) { args = { id: node, px }; this.lastFit = px; }
    }
    if (!args) return;
    Promise.resolve().then(() => {
      try {
        run("layout.resize", args);
      } catch (e) {
        console.log("pull-requests: " + (e?.message ?? e));
      }
    });
  }

  // `pulse`: running checks breathe, as tree-sidebar's PR token does.
  glyph(text, color, bold, pulse = false) {
    const el = div().flex_none().font_family(this.font).text_color(color).child(text)
      .when(pulse, (x) => x.loop("opacity", PULSE));
    return bold ? el.font_bold() : el;
  }

  heading(t, c, slug, label, repo) {
    const count = repo.error ? this.glyph(GLYPHS.warning, t.ansi3) : div().flex_none().text_color(t.muted).child(String(repo.open.length));
    return h_flex().id("repo-" + slug).h(22).flex_none().px(8).gap(7).items_center().text_size(12).cursor_pointer()
      .hover((s) => s.bg(t.hover)).rounded(5)
      .tooltip(repo.error ? slug + ": " + repo.error : slug)
      .on_click((_e, cx) => cx.open_url(repoUrl(slug)))
      .child(div().flex_none().max_w(200).truncate().font_bold().text_color(t.foreground).child(label))
      .child(div().flex_1().h(1).bg(t.border))
      .child(count);
  }

  // The agents (else spaces) working on a PR's branch, from tree-sidebar's shared map, resolved live.
  linkedFor(t, pr) {
    const entry = pr.branch ? (shared("tree-sidebar.branch-agents") ?? {})[pr.branch] : null;
    const live = agents();
    const out = [];
    for (const address of entry?.agents ?? []) {
      const a = live.find((x) => x.address === address);
      if (!a) continue;
      const tab = typeof a.tab_name === "string" && a.tab_name.trim() && !/^\d+$/.test(a.tab_name.trim()) ? a.tab_name.trim() : null;
      out.push({
        label: a.pane_name || tab || a.program?.name || a.app || "agent",
        sub: a.space_name || "",
        status: shared(STATUS_LOOK_KEY)?.colors?.[a.status] || t[a.status] || t.unknown,
        mark: agentMark(t, a),
        onClick: (cx) => { this.hover.close(); cx?.notify(); run("agent.focus", { terminal: address }); },
      });
    }
    if (out.length) return out;
    for (const id of entry?.spaces ?? []) {
      const s = spaces().find((x) => x.id === id);
      if (s) out.push({ label: s.name, sub: "", status: t.idle, onClick: (cx) => { this.hover.close(); cx?.notify(); run("space.select", { id }); } });
    }
    if (out.length || !pr.branch || pr.merged_at) return out;
    // Nobody works on the branch: a workspace on it (ez-worktree shows the checkout that has it,
    // else makes one tracking the branch).
    return [{
      label: "Create workspace", sub: pr.branch, status: t.dim,
      mark: h_flex().flex_none().size(12).items_center().justify_center().child(svg("mods/workspace-chrome/plus.svg").size(10).text_color(t.accent)),
      onClick: (cx) => this.workspaceFor(pr, cx),
    }];
  }

  // Opens the worktree dialog on `pr`'s branch, in a space of its repo.
  workspaceFor(pr, cx) {
    this.hover.close();
    const want = /github\.com\/([^/]+\/[^/]+)\/pull\//.exec(pr.url || "")?.[1]?.toLowerCase();
    cx.spawn(async () => {
      for (const s of spaces()) {
        if (!s.folder) continue;
        let r = null;
        try { r = await exec("git", ["-C", s.folder, "remote", "get-url", "origin"], { ...(s.machine ? { on: s.machine } : {}), timeout: 10000 }); } catch (_) {}
        if (r?.code !== 0 || slugFromRemote(r.stdout)?.toLowerCase() !== want) continue;
        openOverlay({ mod: "ez-worktree", kind: "dialog", width: 440, height: 260, props: { folder: s.folder, machine: s.machine ?? null, action: "new", branch: pr.branch } });
        return;
      }
      notify({ title: "No space for this repo", body: `Open a space in a ${want ?? "repo"} checkout first.`, level: "warning", timeout: 4000 });
    });
  }

  prRow(t, c, slug, pr, merged) {
    const glyphs = statusGlyphs(pr);
    const checks = hasChecks(pr);
    const open = this.open.has(pr.url);
    const tail = glyphs.length && /^ci_/.test(glyphs[glyphs.length - 1].color) ? glyphs.pop() : null;
    const dim = pr.draft || merged;
    const toggle = () => (_e, cx) => {
      cx.stop_propagation();
      if (this.open.has(pr.url)) this.open.delete(pr.url);
      else this.open.add(pr.url);
      cx.notify();
    };
    const row = h_flex().id("pr-" + slug + "#" + pr.number).h(22).flex_none().pl(18).pr(8).gap(6).items_center().text_size(12)
      .cursor_pointer().hover((s) => s.bg(t.hover)).rounded(5)
      .on_mouse_down("left", () => this.hover.close())
      .on_mouse_down("right", () => this.hover.close())
      .on_click((_e, cx) => cx.open_url(pr.url))
      .child(div().flex_none().text_color(dim ? t.dim : c.id).child((pr.draft ? GLYPHS.draft : "") + "#" + pr.number))
      .child(div().flex_1().min_w(0).truncate().text_color(dim ? t.dim : t.muted).child(pr.branch || pr.title))
      .children(glyphs.map((g) => this.glyph(g.text, c[g.color], g.bold, g.pulse)))
      .when(checks, (el) => el.child(h_flex().id("toggle-" + pr.url).flex_none().gap(4).items_center().px(2).rounded(4)
        .hover((s) => s.bg(t.selected)).on_click(toggle())
        .when(Boolean(tail), (e2) => e2.child(this.glyph(tail.text, c[tail.color], tail.bold, tail.pulse)))
        .child(div().text_color(t.muted).child(open ? GLYPHS.collapse : GLYPHS.expand))))
      .when(!checks && tail, (el) => el.child(this.glyph(tail.text, c[tail.color], tail.bold, tail.pulse)));
    return this.withCard(t, c, pr, row);
  }

  // The whole row is the hover target: resting on it opens the PR's card beside it.
  withCard(t, c, pr, row) {
    const key = "pr:" + pr.url;
    const open = this.hover.shown === key;
    return prCard(t, c, pr, {
      key, trigger: row, open, armed: this.hover.armed, now: Date.now(), font: this.font, alpha,
      checkIcon: "mods/pull-requests/icons/check-circle-filled.svg",
      linked: open ? this.linkedFor(t, pr) : [],
      hover: (part, hovered, cx) => this.hover.over(key, part, hovered, cx),
      detail: open ? this.hover.detail : null,
      detailArmed: this.hover.detailArmed,
      hoverDetail: (name, part, hovered, cx) => this.hover.overDetail(key, name, part, hovered, cx),
    });
  }

  checkRows(t, c, pr) {
    const rows = [];
    for (const check of pr.checks || []) {
      const g = checkGlyph(check.state);
      rows.push(h_flex().id("check-" + pr.url + check.name).h(20).flex_none().pl(34).pr(8).gap(6).items_center().text_size(11.5)
        .cursor_pointer().hover((s) => s.bg(t.hover)).rounded(5)
        .on_click((_e, cx) => { if (check.url) cx.open_url(check.url); else cx.open_url(pr.url + "/checks"); })
        .child(this.glyph(g.text, g.color ? c[g.color] : t.dim, g.bold, g.pulse))
        .child(div().flex_1().min_w(0).truncate().text_color(check.state === "fail" ? t.foreground : t.muted).child(check.name)));
    }
    const n = pr.ci_counts || {};
    const unlisted = Math.max((n.fail || 0) + (n.pending || 0) - (pr.checks || []).length, 0);
    const parts = [];
    if (n.pass > 0) parts.push(div().flex_none().font_family(this.font).text_color(c.ci_pass).child(GLYPHS.ci_pass + " " + n.pass));
    if (n.skipped > 0) parts.push(div().flex_none().font_family(this.font).text_color(t.dim).child(GLYPHS.skipped + " " + n.skipped));
    if (unlisted > 0) parts.push(div().flex_none().text_color(t.muted).child("+" + unlisted + " more"));
    if (parts.length) {
      rows.push(h_flex().id("checks-" + pr.url).h(20).flex_none().pl(34).pr(8).gap(10).items_center().text_size(11.5)
        .cursor_pointer().hover((s) => s.bg(t.hover)).rounded(5)
        .on_click((_e, cx) => cx.open_url(pr.url + "/checks"))
        .children(parts));
    }
    return rows;
  }

  // An open hover card draws over the panes, but a web pane's page draws above everything the
  // app draws: while one is open, web panes show a still of their page instead.
  coverWebs(open) {
    if (open === Boolean(this.webCovered)) return;
    this.webCovered = open;
    herdr.setWebCovered?.(open);
  }

  render() {
    this.coverWebs(Boolean(this.hover.shown));
    const t = theme();
    const cfg = config(props());
    const c = palette(cfg, t);
    this.font = cfg.glyph_font;
    const value = this.value;
    const repos = value && value.repos ? value.repos : {};
    const slugs = Object.keys(repos);
    const names = slugs.map((s) => s.split("/")[1]);
    const cutoff = Date.now() - cfg.merged_hours * 3600000;
    const rows = [];
    // A repo with nothing to show (no open PR, none merged lately, no error) gets no heading.
    const recent = (repo) => (repo.merged || []).some((pr) => Date.parse(pr.merged_at) >= cutoff);
    const shown = slugs.filter((s) => repos[s].error || repos[s].open.length > 0 || recent(repos[s]));
    shown.forEach((slug, n) => {
      const i = slugs.indexOf(slug);
      const repo = repos[slug];
      const label = names.filter((n) => n === names[i]).length > 1 ? slug : names[i];
      if (n > 0) rows.push(div().h(6).flex_none());
      rows.push(this.heading(t, c, slug, label, repo));
      if (repo.error) {
        rows.push(div().h(18).flex_none().pl(18).pr(8).truncate().text_size(11).text_color(t.ansi3).child(GLYPHS.warning + " " + repo.error));
      }
      // Newest at the top: the doc keeps open PRs oldest first and merged ones by merge time.
      for (const pr of [...repo.open].reverse()) {
        rows.push(this.prRow(t, c, slug, pr, false));
        if (this.open.has(pr.url)) rows.push(...this.checkRows(t, c, pr));
      }
      for (const pr of [...(repo.merged || [])].reverse()) {
        if (!(Date.parse(pr.merged_at) >= cutoff)) continue;
        rows.push(this.prRow(t, c, slug, pr, true));
      }
    });
    const empty = !shown.length;
    if (this.fault) rows.push(div().text_size(10).text_color(t.ansi1).child(this.fault));
    const collapsed = isCollapsed();
    this.fit(cfg.node);
    const note = value && value.error && !slugs.some((s) => repos[s].error) ? value.error : null;
    return v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border).text_size(13)
      .child(h_flex().id("pr-header").h(31).pl(16).pr(10).gap(6).flex_none().items_center().text_size(11.5).text_color(c.header)
        .cursor_pointer().hover((s) => s.text_color(t.foreground))
        .tooltip(collapsed ? "Show pull requests" : "Hide pull requests")
        .on_click((_e, cx) => { setShared(COLLAPSED, !collapsed); cx.notify(); })
        .child(div().flex_none().w(10).child(collapsed ? GLYPHS.expand : GLYPHS.collapse))
        .child("Pull requests")
        .when(collapsed && slugs.length > 0, (el) => el.child(div().flex_none().text_color(t.dim)
          .child(String(slugs.reduce((n, s) => n + repos[s].open.length, 0))))))
      // Named: an unnamed scroll list is numbered by draw order, so a card opening or closing renamed it,
      // every row in it lost its state, and a press that closed a card never became a click.
      .when(!collapsed, (el) => el.child(v_flex().id(`${this.me}-list`).flex_1().min_h(0).px(8).overflow_y_scrollbar().mode(this.overflow ? "always" : "scrolling").track_scroll(this.scroll)
        // Measured at its natural height, even when the block is smaller and it scrolls.
        .child(v_flex().id("pr-content").flex_none().pb(10)
          .on_size_change((size, cx) => {
            if (Math.abs((this.contentH ?? 0) - size.height) < 0.5) return;
            this.contentH = size.height;
            cx.notify();
          })
          .when(Boolean(note), (el) => el.child(div().flex_none().px(8).pb(4).text_size(11).text_color(t.ansi3).child(GLYPHS.warning + " " + note)))
          .when(empty, (el) => el.child(div().px(8).text_size(11.5).text_color(t.dim).child(!value ? "Loading…" : slugs.length ? "No pull requests" : "No watched repos")))
          .children(rows))));
  }
}
