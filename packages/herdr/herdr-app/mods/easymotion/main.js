// ctrl-; (keys.json): easymotion. One key labels every space, agent, tab and pane on screen; type a label
// and focus jumps there. Esc, an unknown letter, a click elsewhere, focus loss or ctrl-; cancels.
//
// Two copies of this mod run (as in copy-mode): the shown one (a zero-size block in the layout, the
// tracker) gets `easymotion.start`, works out the targets and opens the other as a window overlay over
// the tab area. The overlay takes the keyboard and draws the pane tint and the big pane keycaps.
// The sidebar rows and tabs draw their own small keycaps (tree-sidebar and tab-status) from
// shared("easymotion") = { typed, labels: { [kind:id]: label } }, null when idle.
// `easymotion.key-<keystroke>` drives an open motion from a script (`herdr-app do easymotion.key-a`).
import { View, div } from "gpui-kit";
import { closeOverlay, focused, layout, nextCommand, openOverlay, panes, props, run, setShared, settings, shared, tabLayout } from "herdr";
import { assignLabels, findNode, jumpCommand, match, nextTyped, paneOrder, paneRects, rankTargets, split } from "./model.js";

const MONO = "JetBrains Mono";
const INK = "#1b1238";
const MUTED = "#1b12385c";
const FILL = "#d6c2ff";
const RING = "#c6a6ff";
const TINT = "#12151f4d"; // 30%
const OPACITY = 0.7;
const DIMMED = 0.25;

// Window size, read while the shown copy renders (the only time GPUI allows it).
let viewport = null;
// The open overlay copy, so the tracker can cancel it and scripts can drive it.
let active = null;
// The sidebar was hidden when the motion started: hide it again when it ends.
let showedSidebar = false;
// The tab was zoomed when the motion started: { zoomed, group, pane }, to zoom it back unless a pane was picked.
let unzoomed = null;

function restoreZoom() {
  const z = unzoomed;
  unzoomed = null;
  if (!z) return;
  try {
    if (z.group) run("pane.zoom_group", { pane: z.pane, mode: "on" });
    else run("pane.zoom", { pane: z.zoomed, mode: "on" });
  } catch (e) { console.warn(`easymotion: ${e?.message ?? e}`); }
}

// "ctrl-;" or "backspace" into the KeyEvent fields the overlay reads.
function keyEvent(spec) {
  const parts = spec.split("-");
  const key = parts.pop() || "-";
  const has = (m) => parts.includes(m);
  return { key, keystroke: spec, modifiers: { shift: has("shift"), control: has("ctrl"), alt: has("alt"), platform: has("cmd"), function: false } };
}

const sidebarHidden = () => {
  try { return Boolean(findNode(layout(), "sidebar")?.hidden); } catch { return false; }
};

function hideSidebarAgain() {
  if (!showedSidebar) return;
  showedSidebar = false;
  try { run("layout.hide", { id: "sidebar" }); } catch (e) { console.warn(`easymotion: ${e?.message ?? e}`); }
}

// Works out the targets and opens the overlay. Called once the sidebar (if it was hidden) has rendered.
function begin() {
  const f = focused();
  const tab = f?.tab;
  const tl = tab ? tabLayout(tab) : null;
  const all = panes();
  const zoom = Number(settings()?.zoom) || 1;
  const vp = viewport ?? { width: 1512, height: 949 };
  const geo = tl ? paneRects({ layout: layout(), viewport: vp, zoom, tabLayout: tl, panes: all }) : null;
  // A lone pane gets no label: there is nowhere else to go.
  const rects = geo && geo.rects.length > 1 ? geo.rects : [];
  const order = paneOrder(rects);
  const byId = new Map(rects.map((r) => [r.pane, r]));
  // leap-style: the targets closest to the focus get the first (home-row) labels.
  const keys = rankTargets({
    sidebar: shared("easymotion.targets.sidebar"),
    tabs: shared("easymotion.targets.tabs"),
    panes: order.map((id) => {
      const r = byId.get(id);
      return { key: `pane:${id}`, cx: r.x + r.w / 2, cy: r.y + r.h / 2 };
    }),
    focus: { space: f?.space, tab: f?.tab, pane: f?.pane, terminal: f?.agent ?? f?.terminal },
  });
  if (!keys.length) { hideSidebarAgain(); restoreZoom(); return; }
  const labels = assignLabels(keys);
  const names = {};
  const ps = [];
  for (const id of order) {
    const r = byId.get(id);
    const info = all.find((p) => p.pane === id);
    names[id] = (info?.name ?? info?.title ?? "") || "";
    // Overlay-local logical px: offsets from the area, divided by the zoom.
    ps.push({ pane: id, x: (r.x - geo.area.x) / zoom, y: (r.y - geo.area.y) / zoom, w: r.w / zoom, h: r.h / zoom });
  }
  setShared("easymotion", { typed: "", labels });
  if (!geo) { setShared("easymotion", null); hideSidebarAgain(); restoreZoom(); return; }
  openOverlay({
    mod: "easymotion", kind: "window", frame: "none",
    at: { x: geo.area.x, y: geo.area.y }, width: geo.area.w / zoom, height: geo.area.h / zoom,
    props: { panes: ps, names },
  });
}

function start(cx) {
  if (active) { active.end(); return; }
  if (shared("easymotion")) setShared("easymotion", null);
  let wait = false;
  // A zoomed tab is unzoomed so every pane gets a label.
  const f = focused();
  const tl = f?.tab ? tabLayout(f.tab) : null;
  if (tl?.zoomed && f?.pane) {
    const node = findNode(tl.root, tl.zoomed);
    unzoomed = { zoomed: tl.zoomed, group: Boolean(node && node.kind !== "pane"), pane: f.pane };
    run("pane.zoom", { pane: f.pane, mode: "off" });
    wait = true;
  }
  if (sidebarHidden()) {
    showedSidebar = true;
    run("layout.show", { id: "sidebar" });
    wait = true;
  }
  if (!wait) { begin(); return; }
  // Give the layout and tree-sidebar a moment to render (and publish its targets).
  cx.timer.after(150, () => {
    try { begin(); } catch (e) { console.warn(`easymotion: ${e?.message ?? e}`); hideSidebarAgain(); restoreZoom(); }
  });
}

/** A keycap at either size. `label` uppercase, its typed prefix muted. */
function keycap({ label, typed, big, dim, id, onClick }) {
  const { typed: t, rest } = split(label, typed);
  const stop = (_e, cx) => cx.stop_propagation();
  const el = div().id(id).flex_none().flex().items_center().justify_center().bg(FILL).border_1().border_color(RING)
    .font_family(MONO).font_bold().text_color(INK).cursor_pointer()
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); onClick(); });
  if (big) el.h(58).min_w(58).px(17).rounded(15).text_size(28).shadow_lg();
  else el.h(18).min_w(18).px(5).rounded(5).text_size(11).shadow_sm();
  el.opacity(dim ? DIMMED : OPACITY);
  if (t) el.child(div().text_color(MUTED).child(t.toUpperCase()));
  el.child(div().child(rest.toUpperCase()));
  return el;
}

export default class EasymotionMod extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.cx = cx;
    if (!p.overlay) {
      // The shown copy: waits for keys.json commands.
      cx.spawn(async () => {
        for (;;) {
          const c = await nextCommand();
          try {
            if (c === "start") start(cx);
            else if (c.startsWith("key-") && active) active.press(keyEvent(c.slice(4)));
          } catch (e) {
            console.warn(`easymotion ${c}: ${e?.message ?? e}`);
          }
        }
      });
      return;
    }
    this.overlay = p.overlay;
    this.panes = p.panes ?? [];
    this.names = p.names ?? {};
    this.typed = "";
    this.ended = false;
    this.armed = false;
    active = this;
    this.handle = cx.focus_handle();
    const focus = () => {
      this.handle.focus();
      cx.timer.after(0, () => { if (this.handle.is_focused()) this.armed = true; });
    };
    focus();
    cx.timer.after(50, focus);
    cx.timer.after(600, focus);
    // A plain FocusHandle has no blur hook: poll, once the first focus has landed.
    this.poll = cx.timer.every(200, () => {
      if (this.ended) return;
      if (this.armed && !this.handle.is_focused()) this.end();
    });
  }

  // Ends the motion with no jump (or after one): labels and tint off, sidebar back, overlay closed.
  // `keepUnzoomed`: a pane was picked, so the tab stays unzoomed; otherwise a zoom the motion undid comes back.
  end(then, keepUnzoomed = false) {
    if (this.ended) return;
    this.ended = true;
    if (active === this) active = null;
    try { this.poll?.cancel?.(); } catch { /* already gone */ }
    setShared("easymotion", null);
    closeOverlay(this.overlay);
    hideSidebarAgain();
    if (keepUnzoomed) unzoomed = null;
    else restoreZoom();
    if (then) then();
  }

  jump(key) {
    const cmd = jumpCommand(key);
    this.end(() => {
      if (!cmd) return;
      try { run(cmd[0], cmd[1]); } catch (e) { console.warn(`easymotion jump ${key}: ${e?.message ?? e}`); }
    }, key.startsWith("pane:") && key !== `pane:${unzoomed?.pane}`); // the same pane picked: zoom comes back
  }

  onKey(e, cx) {
    cx.stop_propagation();
    this.press(e);
  }

  press(e) {
    if (this.ended) return;
    const mods = e.modifiers ?? {};
    if (e.keystroke === "ctrl-;" || (mods.control && e.key === ";")) { this.end(); return; }
    if (mods.control || mods.alt || mods.platform) return;
    const r = nextTyped(this.typed, e.key);
    if (r.action === "ignore") return;
    if (r.action === "cancel") { this.end(); return; }
    const s = shared("easymotion");
    const labels = s?.labels ?? {};
    this.typed = r.typed;
    if (r.action === "type") {
      const m = match(labels, this.typed);
      if (m.done) { this.jump(m.done); return; }
      if (m.dead) { this.end(); return; }
    }
    setShared("easymotion", { typed: this.typed, labels });
    this.cx.notify();
  }

  render() {
    if (!this.overlay) {
      try { viewport = globalThis.window?.viewport_size?.() ?? viewport; } catch { /* not in a render */ }
      return div();
    }
    const s = shared("easymotion");
    if (!s && !this.ended) {
      // A label was clicked in the sidebar or tab bar (it already jumped): just close.
      this.cx.timer.after(0, () => this.end());
      return div();
    }
    const labels = s?.labels ?? {};
    const typed = s?.typed ?? "";
    const lit = (id) => (labels[`pane:${id}`] ?? "").startsWith(typed);
    const root = div().id("easymotion").relative().size_full().track_focus(this.handle)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_mouse_down("left", () => this.end());
    for (const r of this.panes) {
      root.child(div().absolute().left(r.x).top(r.y).w(r.w).h(r.h).bg(TINT));
    }
    for (const r of this.panes) {
      const key = `pane:${r.pane}`;
      const label = labels[key];
      if (!label) continue;
      const W = 240;
      const name = this.names[r.pane];
      const box = div().absolute().left(r.x + r.w / 2 - W / 2).top(r.y + r.h / 2 - 29).w(W)
        .flex().flex_col().items_center()
        .child(keycap({ label, typed, big: true, dim: !lit(r.pane), id: `kc-${r.pane}`, onClick: () => this.jump(key) }));
      if (name) {
        box.child(div().mt(8).px(8).py(2).rounded(8).bg("#12151fb3").text_size(11).text_color("#dfe4f5")
          .max_w(W).overflow_hidden().whitespace_nowrap().opacity(lit(r.pane) ? 1 : DIMMED).child(name));
      }
      root.child(box);
    }
    root.child(div().absolute().right(12).bottom(12).flex().items_center().gap(6).px(10).py(4).rounded(10)
      .bg("#12151fcc").border_1().border_color("#c6a6ff59").font_family(MONO).text_size(11)
      .child(div().text_color("#c6a6ff").font_bold().child("MOTION"))
      .child(div().text_color("#dfe4f5").child(typed.toUpperCase())));
    return root;
  }
}
