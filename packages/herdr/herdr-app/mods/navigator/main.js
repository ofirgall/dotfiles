// The TUI's herdr-navigator (prefix+space) for the app: one fuzzy list of spaces, agents,
// zoxide folders and project roots; Enter focuses or opens. Two roles:
//  - a zero-size block in the layout (no overlay prop): remembers which spaces were shown
//    and takes the key commands `navigator.open` and `navigator.jump-back`;
//  - the overlay itself (mod.open navigator, mod.json "overlay").
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, agents, run, exec, home, theme, props, closeOverlay, shared, setShared, nextCommand } from "herdr";
import { SOURCES, ROOTS, STATUS_GLYPH, buildEntries, rank, remember, previousSpace, toggleMark, cycleFilter, rootDirs, findArgs } from "./model.js";

const HISTORY = "navigator.history";
const MARKS = "navigator.marks";
const LABEL = { workspace: "space", agent: "agent", zoxide: "zoxide", root: "root" };
const FILTER_NAME = { null: "All", workspace: "Spaces", agent: "Agents", zoxide: "Zoxide", root: "Roots" };
// Ctrl keys that pick a source (the TUI's filter keys that exist here).
const FILTER_KEYS = { w: "workspace", a: "agent", z: "zoxide", r: "root" };
const ROW = 34;

// Folders from the last open, so the list is full at once; refreshed on every open.
let cache = { zoxide: [], roots: [] };

const history = () => (Array.isArray(shared(HISTORY)) ? shared(HISTORY) : []);
const marks = () => (Array.isArray(shared(MARKS)) ? shared(MARKS) : []);

async function folders() {
  const h = home();
  const lines = (r) => (r.code === 0 ? r.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : []);
  const [z, ...found] = await Promise.all([
    exec("zoxide", ["query", "-l"]).catch(() => ({ code: 1 })),
    ...ROOTS.map((root) => exec("find", findArgs(root, h)).catch(() => ({ code: 1 }))),
  ]);
  // find exits 1 for an unreadable folder but still lists the rest.
  return { zoxide: lines(z), roots: found.flatMap((r) => rootDirs(r.stdout ?? "")) };
}

export default class Navigator extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null;
    if (!this.overlay) return this.initTracker(cx);
    this.query = "";
    this.filter = null;
    this.at = 0;
    this.folders = cache;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Jump to a space, agent or folder…  (!agent @status /path)" });
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.go(this.results()[this.at], cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    cx.spawn(async (cx) => {
      try {
        cache = this.folders = await folders();
      } catch (e) {
        console.warn(`navigator: ${e?.message ?? e}`);
      }
      cx.notify();
    });
  }

  initTracker(cx) {
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        try {
          if (name === "open") run("mod.open", { name: "navigator" });
          else if (name === "jump-back") {
            const id = previousSpace(history(), spaces());
            if (id) run("space.select", { id });
          } else console.warn(`navigator: unknown command "${name}"`);
        } catch (e) {
          console.warn(`navigator ${name}: ${e?.message ?? e}`);
        }
      }
    });
  }

  dismiss() {
    closeOverlay(this.overlay);
  }

  results() {
    const list = buildEntries({ spaces: spaces(), agents: agents(), zoxide: this.folders.zoxide, roots: this.folders.roots, home: home() });
    return rank(list, this.query, { filter: this.filter, marks: marks(), previous: previousSpace(history(), spaces()) });
  }

  go(e) {
    if (!e) return;
    this.dismiss();
    run(e.action[0], e.action[1]);
  }

  move(by, n) {
    if (!n) return;
    this.at = (this.at + by + n) % n;
    this.scroll.scroll_to_item(this.at);
  }

  glyph(t, e) {
    if (e.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    const g = e.status ? STATUS_GLYPH[e.status] ?? "○" : e.source === "workspace" ? "·" : e.source === "agent" ? "○" : "›";
    return div().w(12).flex_none().text_color(e.status ? (t[e.status] ?? t.dim) : t.dim).child(g);
  }

  renderTracker() {
    // Every space shown goes first in the history (for jump-back and the "previous" row).
    const active = spaces().find((s) => s.active)?.id;
    const h = history();
    const next = remember(h, active);
    if (next !== h) setShared(HISTORY, next);
    return div();
  }

  render() {
    if (!this.overlay) return this.renderTracker();
    const t = theme();
    const rows = this.results();
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const sel = rows[this.at];
    const marked = new Set(marks());
    const previous = previousSpace(history(), spaces());

    const row = (e, i) => {
      const on = i === this.at;
      const prev = e.key === `workspace:${previous}`;
      return h_flex()
        .id(`nav-${e.key}`)
        .flex_none()
        .h(ROW)
        .mx(4)
        .px(10)
        .gap(10)
        .rounded(7)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click(() => this.go(e))
        .child(div().w(10).flex_none().text_color(t.accent).child(on ? "→" : marked.has(e.key) ? "◆" : ""))
        .child(this.glyph(t, e))
        .child(div().flex_none().max_w(260).truncate().text_color(t.foreground).when(e.active, (d) => d.font_semibold()).child(e.title))
        .when(prev, (el) => el.child(div().flex_none().text_size(11).text_color(t.blocked).child("previous")))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(e.subtitle))
        .child(div().flex_none().text_size(10.5).text_color(e.source === "zoxide" || e.source === "root" ? (e.space ? t.accent : t.dim) : t.muted)
          .child(e.space && (e.source === "zoxide" || e.source === "root") ? "open" : LABEL[e.source]));
    };

    const chip = (f) =>
      div()
        .id(`nav-f-${f}`)
        .px(8)
        .py(2)
        .rounded(5)
        .text_size(11)
        .cursor_pointer()
        .text_color(this.filter === f ? t.foreground : t.dim)
        .when(this.filter === f, (el) => el.bg(t.hover))
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          this.filter = f;
          this.at = 0;
          this.input.focus();
          cx.notify();
        })
        .child(FILTER_NAME[f]);

    return v_flex()
      .id("navigator")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((ev, cx) => {
        const k = ev.key;
        const ctrl = ev.modifiers.control;
        if (k === "escape") {
          // Back out of a filter or query first, then close (the TUI's Esc).
          if (this.filter || this.query) {
            this.filter = null;
            this.input.set_value("");
            this.query = "";
            this.at = 0;
          } else return this.dismiss();
        } else if (k === "down" || (ctrl && k === "n")) this.move(1, rows.length);
        else if (k === "up" || (ctrl && k === "p")) this.move(-1, rows.length);
        else if (k === "tab") {
          this.filter = cycleFilter(this.filter, ev.modifiers.shift ? -1 : 1);
          this.at = 0;
        } else if (ctrl && FILTER_KEYS[k]) {
          this.filter = this.filter === FILTER_KEYS[k] ? null : FILTER_KEYS[k];
          this.at = 0;
        } else if (ctrl && k === "u") {
          this.filter = null;
          this.input.set_value("");
          this.query = "";
          this.at = 0;
        } else if (ctrl && (k === "b" || k === "s")) {
          // Mark (pin) the selected entry ahead of the source order. ctrl-s too, since a
          // global ctrl-b prefix binding takes ctrl-b first.
          if (sel) setShared(MARKS, toggleMark(marks(), sel.key));
        } else if (ctrl && k === "x") {
          // Close the open space the selected entry is in (space.close asks first).
          if (sel?.space) {
            this.dismiss();
            run("space.close", { id: sel.space });
          }
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex().items_center().gap(4)
          .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Navigator"))
          .children([null, ...SOURCES].map(chip))
          .child(div().id("nav-esc").ml(6).px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.dismiss()).child("Esc")),
      )
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        v_flex()
          .id("nav-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scroll()
          .track_scroll(this.scroll)
          .children(rows.length ? rows.map(row) : [div().px(14).py(8).text_color(t.dim).child("Nothing matches.")]),
      )
      .child(
        h_flex().flex_none().gap(14).px(4).text_size(11).text_color(t.dim)
          .child("↵ open")
          .child("tab source")
          .child("^w ^a ^z ^r filter")
          .child("^s mark")
          .child("^x close space")
          .child("^u clear"),
      );
  }
}
