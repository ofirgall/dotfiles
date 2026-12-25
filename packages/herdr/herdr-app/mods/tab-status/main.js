import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle, Popup } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, setShared, layout, settings, agents, terminals, props, focused, nextCommand } from "herdr";
import * as herdr from "herdr";
import { Flip, SLIDE } from "./flip.js";
import { CHAR_PX, nameCap } from "./fit.js";
import { tabPreview } from "./preview.js";
import { isWatched } from "./agent-model/notify.js";
import { motion, publish, DIM } from "./easymotion.js";
import { pillPlan, chatStatus, withLeaving } from "./strip.js";
import { parseCommand, keyAction } from "./keys.js";
import { mostUrgent } from "./glyphs.js";

const PREVIEW_OPEN_MS = 450, PREVIEW_CLOSE_MS = 150;
// How long a closing shell pill stays drawn: SLIDE's duration and a little.
const LEAVE_MS = 240;
import { forkOf } from "./glyphs.js";
import { tabStatus, resolveProps, tabLook, watchedTabs, tabReview, REVIEW_GLYPH, REVIEW_DONE_GLYPH, NOTIFY_GLYPH, NOTIFY_COLOR, ZOOM_GLYPH, ZOOM_COLOR } from "./status.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

/** Whether node `id` is the first child of the node holding it (a top bar); null when absent. */
function isFirstInColumn(node, id) {
  const kids = node?.children ?? [];
  if (kids.some((c) => c?.id === id)) return kids[0]?.id === id;
  for (const child of kids) {
    const r = isFirstInColumn(child, id);
    if (r !== null) return r;
  }
  return null;
}

/** `#rrggbb` with an alpha (0..1) as `#rrggbbaa`; anything else unchanged. */
const alpha = (color, a) => /^#[0-9a-f]{6}$/i.test(color ?? "") ? color + Math.round(a * 255).toString(16).padStart(2, "0") : color;

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

// Brings back a hidden sidebar, and unfolds the rail (narrower than 160 px, as sidebar-header
// goes by) to the width sidebar-header remembered.
function expandSidebar(sidebar) {
  if (sidebar?.hidden) run("layout.show", { id: "sidebar" });
  if ((sidebar?.size?.px ?? Infinity) < 160) {
    setShared("sidebar.collapsed", false);
    run("layout.resize", { id: "sidebar", px: shared("sidebar.width") ?? 268 });
  }
}

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    this.middle = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    // Moved tabs slide to their new place.
    this.flip = new Flip("left", () => settings().zoom ?? 1);
    // Shell pills open and close (render): keys that just appeared, the ones closing ({ key, tab, owner, n, at }),
    // the shell keys drawn last time, and each shell pill's own width.
    this.entering = new Set(); this.leaving = new Map(); this.shellsDrawn = new Map(); this.shellW = new Map();
    // For the names' cap (fit.js): the bar's width, and each tab's width without its name.
    this.view = 0; this.chrome = new Map(); this.tabW = new Map(); this.nameW = new Map();
    // The tab keys: here, not in the sidebar, as commands only reach a mod on screen.
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        try {
          const cmd = parseCommand(name);
          if (!cmd) { console.warn(`tab-status: unknown command "${name}"`); continue; }
          // Computed now, not taken from the last frame: a second quick press steps from the new focus.
          const { entries, selected } = this.pillList(terminals());
          const action = keyAction(cmd, entries && { items: entries, selected });
          if (action) run(...action);
        } catch (e) {
          console.warn(`tab-status ${name}: ${e?.message ?? e}`);
        }
      }
    });
  }

  // What the bar numbers, for render and the tab keys: in Chats mode with a card strip one pill per chat of the focused
  // card (strip.js), else entries is null (the space's tabs). Touches nothing but lastStrip, the strip to fall back on.
  pillList(terms) {
    const mode = shared("tree-sidebar.mode");
    const plan = pillPlan({ mode, strip: shared("tree-sidebar.card-strip"), last: this.lastStrip, focusedTerminal: focused()?.terminal ?? null, spaces: spaces(), panes: panes(), running: terms.filter(x => x.state === "live").map(x => x.address) });
    if (plan) this.lastStrip = plan.strip;
    else if (mode !== "chats") this.lastStrip = null;
    if (!plan) return { plan, entries: null, shellKey: null, selected: -1 };
    // The pills in order: each chat, and right after the selected chat its shells as tabs of their own (the other chats
    // show theirs as a count). All numbered from 1 in this order.
    const entries = plan.chats.flatMap(c => [{ key: c.id, chat: c },
      ...(c.id === plan.selected ? (plan.shells.get(c.id) ?? []).map(x => ({ key: `shell:${x.id}`, tab: x, owner: c.id })) : [])]).map((e, i) => ({ ...e, n: i + 1 }));
    const shellKey = plan.shell != null ? `shell:${plan.shell}` : null;
    return { plan, entries, shellKey, selected: entries.findIndex(e => e.key === (shellKey ?? plan.selected)) };
  }

  // A tab's width without its name (both measured, from the same layout), for the names' cap.
  measured(id, cx) {
    const tab = this.tabW.get(id), name = this.nameW.get(id);
    if (tab == null || name == null) return;
    const prev = this.chrome.get(id), chrome = tab - name;
    this.chrome.set(id, chrome);
    if (prev == null || Math.abs(prev - chrome) > 1) cx.notify();
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // The tab preview opens after the pointer rests on a tab, and closes a moment after it leaves
  // both the tab and the card. While it's open, web panes hide: their pages draw above the app.
  // A key press or a press on the tab closes it (dismissPreview), and it stays closed until the pointer leaves the tab.
  hoverTabChanged(id, on, cx) {
    if (on) {
      if (this.dismissedTab === id) return; // the pointer moved a little, it never left
      this.dismissedTab = null;
      this.overTab = id;
      this.armKey(cx);
      if (this.previewTab) { this.showPreview(id, cx); return; }
      cx.spawn(async (acx) => {
        await acx.sleep(PREVIEW_OPEN_MS);
        if (this.overTab === id) this.showPreview(id, acx);
      });
    } else {
      if (this.dismissedTab === id) this.dismissedTab = null;
      if (this.overTab !== id) return;
      this.overTab = null;
      this.closeSoon(cx);
    }
  }

  // Waits for the next key press (our fork's nextKeyPress; absent on an older app), one wait at a
  // time: as tree-sidebar/hover.js's keyDismiss.
  armKey(cx) {
    if (this.waitingKey) return;
    const key = herdr.nextKeyPress?.();
    if (!key) return;
    this.waitingKey = true;
    cx.spawn(async (acx) => {
      try { await key; } catch { return; } finally { this.waitingKey = false; }
      this.dismissPreview(acx);
    });
  }

  dismissPreview(cx) {
    if (this.overTab) this.dismissedTab = this.overTab;
    this.overTab = null;
    this.overCard = false;
    if (!this.previewTab) return;
    this.previewTab = null;
    herdr.setWebCovered?.(false);
    cx.notify();
  }

  showPreview(id, cx) {
    if (this.previewTab === id) return;
    if (!this.previewTab) herdr.setWebCovered?.(true);
    this.previewTab = id;
    cx.notify();
  }

  closeSoon(cx) {
    cx.spawn(async (acx) => {
      await acx.sleep(PREVIEW_CLOSE_MS);
      if (this.overTab || this.overCard || !this.previewTab) return;
      this.previewTab = null;
      herdr.setWebCovered?.(false);
      acx.notify();
    });
  }

  render(cx) {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const terms = terminals();
    const { plan, entries, shellKey, selected: at } = this.pillList(terms);
    const pillIds = entries ? entries.map(e => e.key) : null;
    // Opening and closing shells: a new one grows from nothing (drawn closed once, then opened under a transition), a
    // gone one is drawn closing (shrinking and fading) for LEAVE_MS before it is dropped.
    const now = Date.now(), live = new Set(pillIds ?? []);
    for (const [k, g] of this.leaving) if (live.has(k) || now - g.at > LEAVE_MS || !plan) this.leaving.delete(k);
    if (plan) for (const [k, e] of this.shellsDrawn) if (!live.has(k)) this.leaving.set(k, { ...e, at: now });
    const fresh = plan ? entries.filter(e => e.tab && !this.shellsDrawn.has(e.key)).map(e => e.key) : [];
    this.shellsDrawn = new Map((entries ?? []).filter(e => e.tab).map(e => [e.key, e]));
    if (fresh.length) { for (const k of fresh) this.entering.add(k); cx.timer.after(20, (cx) => { this.entering.clear(); cx.notify(); }); }
    if (this.leaving.size && !this.leaveTimer) { this.leaveTimer = true; cx.timer.after(LEAVE_MS + 20, (cx) => { this.leaveTimer = false; cx.notify(); }); }
    const drawn = plan ? withLeaving(entries, [...this.leaving.values()]) : null;
    const drawnIds = drawn ? drawn.map(e => e.key) : null;
    const listKey = plan ? "pills" : "tabs";
    const active = plan ? drawnIds.indexOf(shellKey ?? plan.selected) : shown.findIndex(tab => tab.active);
    const selected = plan ? shellKey ?? plan.selected : shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active + 1);
    }
    this.flip.list(listKey, plan ? drawnIds : shown.map(x => x.id), 3);
    const pill = selected ? this.flip.place(listKey, selected) : null;
    // Easymotion: the tabs shown (the bar draws no agents of its own, only a status mark per tab).
    const em = motion();
    // (Pills: the chats' agents, which easymotion focuses with agent.focus.)
    publish("tabs", plan ? entries.map(e => e.chat ? `agent:${e.chat.terminal}` : `tab:${e.tab.id}`) : shown.map(tab => `tab:${tab.id}`));
    const sp = resolveProps(props());
    const fill = sp.activeFill ?? alpha(t.foreground, 0.075), hoverFill = alpha(t.foreground, 0.045);
    const stop = (_e, cx) => cx.stop_propagation();
    const leadOf = (c) => panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
    const names = new Map(shown.map(c => [c.id, label(c, leadOf(c))]));
    const zoom = () => settings().zoom || 1;
    const cap = nameCap(shown.map(c => ({ chrome: this.chrome.get(c.id), name: names.get(c.id).length * CHAR_PX })), this.view, 3);
    // Left scrolled from a time the tabs didn't fit: all fit now, so back to the start (revealing
    // the first tab is the smallest scroll that gets there).
    const off = this.scroll.offset(), content = this.scroll.content_size(), port = this.scroll.viewport_size();
    if (off.x > 0.5 && content.width <= port.width + 1) this.scroll.scroll_to_item(1);
    // Kept hc sub-agents are not the tab's agent: only top-level agents count.
    const subs = new Set(terms.filter(x => x.parent).map(x => x.address));
    const labelsOf = new Map(terms.map(x => [x.address, x.labels || {}]));
    const all = agents();
    const watched = watchedTabs(terms.filter((x) => isWatched(x.labels)).map((x) => x.address), panes());
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // A glyph ending in .svg is an icon path (from the app root), drawn in the status color.
    const markFor = (look) => look && (look.glyph.frames
      ? div().flex_none().w(12).flex().justify_center().font_family(sp.font).text_color(look.bg).frames(look.glyph.frames, sp.animationMs)
      : look.glyph.text.endsWith(".svg")
        ? svg(look.glyph.text).flex_none().size(sp.glyphSize).text_color(look.bg)
        : div().flex_none().font_family(sp.font).text_color(look.bg).child(look.glyph.text));
    const item = (c, i) => {
      const program = leadOf(c)?.program;
      const name = names.get(c.id);
      const review = tabReview(panes(), labelsOf, c.id);
      // With panes hidden (pane.minimize), how many the tab has in all.
      const tabPanes = panes().filter(p => p.tab === c.id);
      const hidden = tabPanes.filter(p => p.minimized).length;
      const look = tabLook(tabStatus(all, c.id, subs), t, sp, c.active, t.chrome);
      const mark = markFor(look);
      // Quiet tabs: no borders and no fill of their own. The selected tab's soft fill is the pill
      // that slides under the tabs (drawn by the tab itself until the pill is placed); an agent's
      // status is its mark and a 2 px line along the tab's bottom (dimmed on inactive tabs).
      const tab = h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        .when(c.active && !pill, el => el.bg(fill)).text_color(c.active ? t.foreground : t.muted)
        .when(em.dim(`tab:${c.id}`), el => el.opacity(DIM))
        .when(!c.active, el => el.hover(s => s.bg(hoverFill)))
        .on_hover((on, cx) => this.hoverTabChanged(c.id, on, cx))
        // First, so it paints under the tab's content.
        .when(Boolean(look), el => el.child(div().absolute().left(10).right(10).bottom(1).h(2).rounded(1).bg(look.bg)))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.dismissPreview(cx); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        // Middle click closes the tab, like a browser: on release over the tab it was pressed on.
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); this.dismissPreview(cx); this.middle = c.id; })
        .on_mouse_up("middle", (_e, cx) => {
          cx.stop_propagation();
          const from = this.middle; this.middle = null;
          if (from === c.id) run("tab.close", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.dismissPreview(cx); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        // The tab's position in its space, like the TUI's "1|" prefix.
        .child(em.keycap(`tab:${c.id}`, `em-tab-${c.id}`) ?? div().flex_none().text_color(c.active ? t.accent : t.dim).when(c.active, el => el.font_bold()).child(String(i + 1)))
        // A codediff review takes the program icon's place.
        .when(Boolean(review), el => el.child(div().flex_none().w(14).flex().justify_center().font_family(sp.font).text_color(sp.reviewColor).child(REVIEW_GLYPH)))
        .when(!review && Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .when(Boolean(sp.forkGlyph) && forkOf(labelsOf.get(leadOf(c)?.terminal)) != null, el => el.child(div().id(`fork-${c.id}`).flex_none().font_family(sp.font).text_color(t.dim).child(sp.forkGlyph)))
        .when(mark && sp.position === "before", el => el.child(mark))
        .child(div().id(`name-${c.id}`).when(cap !== Infinity, el => el.max_w(cap)).truncate().child(name)
          .on_size_change((size, cx) => { this.nameW.set(c.id, size.width / zoom()); this.measured(c.id, cx); }))
        // Outside the truncated name, so a long title never hides it.
        .when(hidden > 0, el => el.child(div().id(`hidden-${c.id}`).flex_none().text_color(t.dim)
          .tooltip(`${hidden} of ${tabPanes.length} panes hidden (Ctrl+Alt+n shows them)`).child(`(${tabPanes.length})`)))
        .when(mark && sp.position === "after", el => el.child(mark))
        // Files viewed of all (in review_color, like the icon), a check when done.
        .when(Boolean(review), el => el.child(h_flex().id(`review-${c.id}`).flex_none().items_center()
          .tooltip(review.left === 0 ? `Review done: all ${review.total} files viewed` : `${review.left} of ${review.total} files left to review`)
          .child(review.left === 0
            ? div().font_family(sp.font).text_color(t.idle).child(REVIEW_DONE_GLYPH)
            : div().font_weight(300).text_color(sp.reviewColor).child(`${review.total - review.left}/${review.total}`))))
        .when(watched.has(c.id), el => el.child(div().id(`notify-${c.id}`).flex_none().font_family(sp.font).font_weight(700).text_color(NOTIFY_COLOR)
          .tooltip("Watching a command: you'll be notified when it finishes").child(NOTIFY_GLYPH)))
        .when(!look && c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(!look && (c.status === "blocked" || c.status === "done"), el => el.child(div().size(6).rounded(3).bg(t[c.status])));
      // A rename or status dot on this or an earlier tab can push the active one out.
      const placed = this.flip.item(tab, "tabs", c.id, (size, cx) => {
        this.tabW.set(c.id, size.width / zoom());
        if (i <= active) { this.scroll.scroll_to_item(active + 1); cx.notify(); }
        this.measured(c.id, cx);
      });
      // Hover: a skeleton of the whole tab (see preview.js), about a fifth of the window wide.
      const width = Math.round(Math.min(560, Math.max(240, (this.barW ?? 1200) * 0.24)));
      // Away from the window edge the row sits on: up from a bottom row, down from a top one.
      return Popup.new(`preview-${c.id}`, placed).anchor(atBottom ? "bottom_center" : "top_center")
        .when(this.previewTab === c.id, el => el.content(div().id(`preview-card-${c.id}`)
          .on_hover((on, cx) => { this.overCard = on; if (!on) this.closeSoon(cx); })
          .child(tabPreview({ tab: c, tl: herdr.tabLayout?.(c.id) ?? null, panes: tabPanes, t, sp, width, height: Math.round(width * 0.58) }))));
    };
    // A chat pill: a tab's look (height, selected fill, status mark and line) for one chat of the strip. Clicking opens the
    // chat (agent.focus, which also activates its space); right-click opens its row's menu in tree-sidebar. No drag, no close.
    // A chat's shells (the other tabs of its space): a count and a tabs mark at the end of its pill, in the accent while
    // one of them is focused; clicking it lists them (term-menu tab-list), and the one chosen is selected.
    const nameOf = (x) => names.get(x.id) ?? label(x, leadOf(x));
    const shellsChip = (c, shells) => {
      const here = plan.shell != null && shells.some(x => x.id === plan.shell);
      return h_flex().id(`pill-shells-${c.id}`).h(21).px(5).gap(4).items_center().flex_none().rounded(5)
        .text_color(here ? t.accent : t.dim).when(here, el => el.font_bold())
        .hover(s => s.bg(hoverFill).text_color(t.foreground))
        .tooltip(`${shells.length} ${shells.length === 1 ? "shell" : "shells"} in this chat's space`)
        .on_mouse_down("left", stop)
        .on_mouse_up("left", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "term-menu", kind: "popup", width: 220, props: { tab: "tab-list", target: { tabs: shells.map(x => ({ id: x.id, name: nameOf(x) })) } } }); })
        .child(String(shells.length))
        .child(svg("mods/workspace-chrome/layers.svg").size(12));
    };
    const pillItem = (c, i) => {
      const on = c.id === plan.selected && !shellKey, target = `agent:${c.terminal}`, shells = c.id === plan.selected ? [] : plan.shells.get(c.id) ?? [];
      const look = tabLook(chatStatus(all, c.terminal, subs, mostUrgent, c.status), t, sp, on, t.chrome);
      const mark = markFor(look);
      const el = h_flex().id(`pill-${c.id}`).h(29).pl(10).pr(shells.length ? 5 : 10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        .when(on && !pill, el => el.bg(fill)).text_color(on ? t.foreground : t.muted)
        .when(em.dim(target), el => el.opacity(DIM))
        .when(!on, el => el.hover(s => s.bg(hoverFill)))
        .when(Boolean(look), el => el.child(div().absolute().left(10).right(10).bottom(1).h(2).rounded(1).bg(look.bg)))
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.dismissPreview(cx); })
        .on_mouse_up("left", () => run("agent.focus", { terminal: c.terminal }))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.dismissPreview(cx); run(`tree-sidebar.chat-menu:${c.id}`); })
        .child(em.keycap(target, `em-pill-${c.id}`) ?? div().flex_none().text_color(on ? t.accent : t.dim).when(on, el => el.font_bold()).child(String(i + 1)))
        .when(mark && sp.position === "before", el => el.child(mark))
        .child(div().id(`pill-name-${c.id}`).max_w(240).truncate().child(c.title))
        .when(c.worktree, el => el.child(div().id(`pill-wt-${c.id}`).flex_none().text_color(t.dim).tooltip("Worktree").child("\u2442")))
        .when(mark && sp.position === "after", el => el.child(mark))
        .when(shells.length > 0, el => el.child(shellsChip(c, shells)));
      return this.flip.item(el, "pills", c.id, (size, cx) => { if (drawnIds.indexOf(c.id) <= active) { this.scroll.scroll_to_item(active + 1); cx.notify(); } });
    };
    // A shell of the selected chat: a tab's look (number, icon, name, status); click selects it, right-click opens the
    // tab's menu.
    const shellPill = (x, n, leaving) => {
      const key = `shell:${x.id}`, on = key === shellKey && !leaving, program = leadOf(x)?.program;
      const look = tabLook(tabStatus(all, x.id, subs), t, sp, on, t.chrome);
      const mark = markFor(look);
      const el = h_flex().id(`pill-${key}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        .when(on && !pill, el => el.bg(fill)).text_color(on ? t.foreground : t.muted)
        .when(em.dim(`tab:${x.id}`), el => el.opacity(DIM))
        .when(!on, el => el.hover(s => s.bg(hoverFill)))
        .when(Boolean(look), el => el.child(div().absolute().left(10).right(10).bottom(1).h(2).rounded(1).bg(look.bg)))
        .when(!leaving, el => el.on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.dismissPreview(cx); })
        .on_mouse_up("left", () => run("tab.select", { id: x.id }))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.dismissPreview(cx); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: x.id, space: spaces().find(p => (p.tabs ?? []).some(y => y.id === x.id))?.id } } }); }))
        .child(em.keycap(`tab:${x.id}`, `em-${key}`) ?? div().flex_none().text_color(on ? t.accent : t.dim).when(on, el => el.font_bold()).child(String(n)))
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .when(mark && sp.position === "before", el => el.child(mark))
        .child(div().id(`pill-name-${key}`).max_w(240).truncate().child(nameOf(x)))
        .when(mark && sp.position === "after", el => el.child(mark));
      return el.on_size_change((size, cx) => {
        const w = size.width / zoom();
        if (Math.abs(w - (this.shellW.get(key) ?? -1)) > 0.5) { this.shellW.set(key, w); cx.notify(); }
      });
    };
    // A shell pill in a box that clips it: opening, the box goes from 0 wide (and clear) to the pill's width; closing,
    // back to 0. The box is the list's item, so the selected fill follows its width as it changes.
    const shellBox = (e) => {
      // A flex row, so the pill keeps its own width inside a narrower box (a block would squeeze it to the box's).
      // Until the pill is measured, the box is left unsized (it opens without the grow).
      const wd = this.shellW.get(e.key), sized = wd > 0;
      const opening = this.entering.has(e.key) && sized, closed = e.leaving || opening;
      const policy = opening ? 0 : SLIDE;
      const box = h_flex().id(`box-${e.key}`).flex_none().overflow_hidden()
        .when(closed, el => el.w(0).opacity(0)).when(!closed && sized, el => el.w(wd).opacity(1))
        .transition("width", policy).transition("opacity", policy)
        .child(shellPill(e.tab, e.n, e.leaving));
      return this.flip.item(box, "pills", e.key, (size, cx) => { if (drawnIds.indexOf(e.key) <= active) { this.scroll.scroll_to_item(active + 1); cx.notify(); } });
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // A bar below the terminals (TUI tab_bar_position = "bottom") is not the title bar.
    const atBottom = isFirstInColumn(root, "tab-status") === false;
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = !atBottom && w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const folded = Boolean(sidebar) && (sidebar.hidden || (sidebar.size?.px ?? Infinity) < 160);
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    this.syncPanel(space, panel, body, enabled);
    this.flip.run(cx);
    const tabs = plan ? drawn.map(e => e.chat ? pillItem(e.chat, e.n - 1) : shellBox(e)) : shown.map(item);
    return h_flex().id("tab-row").size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).when(atBottom, el => el.border_t(1)).when(!atBottom, el => el.border_b(1)).border_color(t.border)
      .on_size_change((size, cx) => { const w = size.width / zoom(); if (Math.abs(w - (this.barW ?? 0)) > 8) { this.barW = w; cx.notify(); } })
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_mouse_up("middle", () => { this.middle = null; })
      .on_scroll_wheel(e => this.wheel(e))
      .when(folded, el => el.child(button("sidebar-expand", svg("mods/workspace-chrome/panel-left.svg").size(14), () => expandSidebar(sidebar)).tooltip("Show sidebar")))
      .child(h_flex().id("tab-scroll").relative().flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((size, cx) => { this.view = size.width / zoom(); if (active >= 0) this.scroll.scroll_to_item(active + 1); cx.notify(); })
        // The selected tab's fill: one pill that slides (and resizes) to the tab selected
        // next. First, so it paints under the tabs, so scroll_to_item counts tabs from 1. Hidden
        // (the tab fills itself) until the tabs up to the selected one are measured.
        .child(div().id("tab-pill").absolute().top(0).bottom(0).flex().items_center()
          .when(Boolean(pill), el => el.left(pill.at).w(pill.size).transition("left", SLIDE).transition("width", SLIDE)
            .child(div().w_full().h(29).rounded(7).bg(fill))))
        .children(tabs))
      // The selected tab is zoomed: one mark just before the + button (other tabs' zoom isn't shown).
      .when(Boolean((plan ? shown.find(x => x.active) : shown[active])?.zoomed), el => el.child(div().id("tab-zoom").flex_none().px(4).font_family(sp.font).text_size(16).text_color(ZOOM_COLOR)
        .tooltip("Zoomed: showing one pane of this tab").child(ZOOM_GLYPH)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
