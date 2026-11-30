// alt-c (keys.json): a vim-style copy mode over the focused terminal's screen and history.
// hjkl 0 ^ $ w b e W B E gg G H M L ctrl-u/d/f, v/V select, o swaps ends, / ? n N search,
// y or Enter copies and exits, Esc/q leaves. A count prefix repeats a motion (3w).
//
// Two copies of this mod run: the shown one (a zero-size block in the layout) gets
// `copy-mode.enter` and opens the other as a small popup that takes the keyboard and drives
// the terminal's own selection (terminal.select), which doubles as the cursor.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { closeOverlay, focused, nextCommand, openOverlay, panes, props, run, terminalRows, terminals, theme } from "herdr";
import * as m from "./motions.js";

const BAR = { width: 460, height: 30 };
const MONO = "JetBrains Mono";

// Window size, read while the shown copy renders (the only time GPUI allows it).
let viewport = null;
// The open copy mode, so `copy-mode.key-<keystroke>` can drive it from a script.
let active = null;

// "ctrl-d" or "shift-g" into the KeyEvent fields CopyMode reads.
function keyEvent(spec) {
  const parts = spec.split("-");
  const key = parts.pop() || "-";
  const has = (m) => parts.includes(m);
  const printable = key.length === 1 && !has("ctrl") && !has("alt") && !has("cmd");
  const key_char = printable ? (has("shift") ? key.toUpperCase() : key) : key === "space" ? " " : undefined;
  return { key, keystroke: spec, key_char, modifiers: { shift: has("shift"), control: has("ctrl"), alt: has("alt"), platform: has("cmd"), function: false } };
}

function enter() {
  const f = focused();
  const terminal = f?.shown ?? f?.terminal;
  if (!terminal) return;
  const at = viewport ? { x: Math.max(0, viewport.width - BAR.width - 16), y: Math.max(0, viewport.height - BAR.height - 40) } : { x: 300, y: 60 };
  openOverlay({ mod: "copy-mode", kind: "popup", frame: "none", width: BAR.width, height: BAR.height, at, props: { terminal } });
}

const posEq = (a, b) => a && b && a.row === b.row && a.col === b.col;

class CopyMode {
  constructor(terminal) {
    this.terminal = terminal;
    this.cursor = null; // set once the selection reports the program's cursor
    this.anchor = null; // visual mode start
    this.mode = null; // null | "cell" | "line"
    this.want = 0; // column j/k aim for
    this.count = "";
    this.pending = ""; // "g" waiting for its second key
    this.input = null; // the search being typed
    this.query = "";
    this.dir = 1;
    this.message = "";
    this.buf = null;
  }

  buffer() {
    if (this.buf) return this.buf;
    const first = terminalRows(this.terminal, 0, 1);
    if (!first) return null;
    this.total = first.total;
    this.buf = m.cachedBuffer((from, count) => terminalRows(this.terminal, from, count), first.total);
    return this.buf;
  }

  // Visible rows: Herdr's view of the history, or the whole buffer on the alternate screen.
  view(buf) {
    const s = panes().find((p) => p.terminal === this.terminal)?.scroll;
    if (s) return { top: s.offset, len: s.len };
    return { top: 0, len: buf.total };
  }

  show() {
    const c = this.cursor;
    if (!c) return;
    if (this.mode) run("terminal.select", { terminal: this.terminal, at: this.anchor, to: c, mode: this.mode });
    else run("terminal.select", { terminal: this.terminal, at: c, to: c, mode: "cell" });
  }

  move(buf, motion, n) {
    let c = this.cursor;
    const keepWant = motion === "j" || motion === "k";
    for (let i = 0; i < n; i++) {
      const v = this.view(buf);
      const half = Math.max(1, Math.floor(v.len / 2));
      switch (motion) {
        case "h": c = m.clamp(buf, { row: c.row, col: c.col - 1 }); break;
        case "l": {
          const chars = buf.row(c.row)?.chars ?? [];
          let col = c.col + 1;
          while (chars[col] === null) col++;
          c = m.clamp(buf, { row: c.row, col });
          break;
        }
        case "j": c = m.clamp(buf, { row: c.row + 1, col: this.want }); break;
        case "k": c = m.clamp(buf, { row: c.row - 1, col: this.want }); break;
        case "w": case "W": c = m.wordForward(buf, c, motion === "W"); break;
        case "b": case "B": c = m.wordBack(buf, c, motion === "B"); break;
        case "e": case "E": c = m.wordEnd(buf, c, motion === "E"); break;
        case "0": c = m.lineStart(c); break;
        case "^": c = m.firstNonBlank(buf, c); break;
        case "$": c = m.lineEnd(buf, c); break;
        case "gg": c = m.clamp(buf, { row: 0, col: 0 }); break;
        case "G": c = m.clamp(buf, { row: buf.total - 1, col: 0 }); break;
        case "H": c = m.firstNonBlank(buf, m.clamp(buf, { row: v.top, col: 0 })); break;
        case "M": c = m.firstNonBlank(buf, m.clamp(buf, { row: v.top + Math.floor((v.len - 1) / 2), col: 0 })); break;
        case "L": c = m.firstNonBlank(buf, m.clamp(buf, { row: v.top + v.len - 1, col: 0 })); break;
        case "ctrl-d": c = m.clamp(buf, { row: c.row + half, col: this.want }); break;
        case "ctrl-u": c = m.clamp(buf, { row: c.row - half, col: this.want }); break;
        case "ctrl-f": c = m.clamp(buf, { row: c.row + v.len, col: this.want }); break;
        case "ctrl-y": c = m.clamp(buf, { row: c.row - v.len, col: this.want }); break;
        case "n": case "N": {
          const hit = m.search(buf, c, this.query, motion === "n" ? this.dir : -this.dir);
          if (!hit) { this.message = this.query ? `not found: ${this.query}` : ""; return; }
          c = hit;
          break;
        }
        default: return;
      }
    }
    const moved = !posEq(c, this.cursor);
    this.cursor = c;
    if (!keepWant && !["ctrl-d", "ctrl-u", "ctrl-f", "ctrl-y"].includes(motion)) this.want = c.col;
    if (moved) this.show();
  }

  yank(buf) {
    if (!this.mode) {
      // yy: the cursor's line.
      run("terminal.select", { terminal: this.terminal, at: this.cursor, to: this.cursor, mode: "line" });
    }
    run("terminal.copy");
    return "exit";
  }

  // Returns "exit" to leave copy mode.
  key(e) {
    const buf = this.buffer();
    if (!buf || !this.cursor) return e.key === "escape" || e.key === "q" ? "exit" : null;
    const mods = e.modifiers ?? {};
    const ch = !mods.control && !mods.platform && !mods.alt ? (e.key_char ?? (e.key.length === 1 ? e.key : null)) : null;
    this.message = "";

    if (this.input !== null) {
      if (e.key === "escape") this.input = null;
      else if (e.key === "enter") {
        this.query = this.input || this.query;
        this.input = null;
        this.move(buf, "n", 1);
      } else if (e.key === "backspace") {
        if (this.input === "") this.input = null;
        else this.input = this.input.slice(0, -1);
      } else if (ch) this.input += ch;
      return null;
    }

    const counted = this.count !== "";
    const n = Math.max(1, Number(this.count) || 1);
    if (ch && /[0-9]/.test(ch) && (ch !== "0" || this.count)) { this.count += ch; return null; }
    this.count = "";

    if (this.pending === "g") {
      this.pending = "";
      if (ch === "g") this.move(buf, "gg", 1);
      return null;
    }

    if (mods.control) {
      const k = { d: "ctrl-d", u: "ctrl-u", f: "ctrl-f", b: "ctrl-y", y: "ctrl-y", c: "exit" }[e.key];
      if (k === "exit") return "exit";
      if (k) this.move(buf, k, n);
      return null;
    }

    const arrow = { left: "h", right: "l", down: "j", up: "k", home: "0", end: "$", pageup: "ctrl-y", pagedown: "ctrl-f" }[e.key];
    if (arrow) { this.move(buf, arrow, n); return null; }
    if (e.key === "escape") {
      if (this.mode) { this.mode = null; this.show(); return null; }
      return "exit";
    }
    if (e.key === "enter") return this.yank(buf);
    switch (ch) {
      case "q": return "exit";
      case "y": return this.yank(buf);
      case "g": this.pending = "g"; return null;
      case "v": case "V": {
        const mode = ch === "v" ? "cell" : "line";
        if (this.mode === mode) this.mode = null;
        else { if (!this.mode) this.anchor = this.cursor; this.mode = mode; }
        this.show();
        return null;
      }
      case "o":
        if (this.mode) { [this.anchor, this.cursor] = [this.cursor, this.anchor]; this.want = this.cursor.col; this.show(); }
        return null;
      case "/": case "?": this.input = ""; this.dir = ch === "/" ? 1 : -1; return null;
      case null: case undefined: return null;
      default:
        if (ch === "G" && counted) {
          // 12G: that line of the buffer.
          this.cursor = m.firstNonBlank(buf, m.clamp(buf, { row: n - 1, col: 0 }));
          this.want = this.cursor.col;
          this.show();
        } else if ("hjklwbeWBE0^$GHMLnN".includes(ch)) this.move(buf, ch, ch === "G" ? 1 : n);
        return null;
    }
  }

  // The status line: mode, search prompt or message, and where the cursor is.
  status() {
    const mode = this.mode === "line" ? "V-LINE" : this.mode ? "VISUAL" : "COPY";
    const left = this.input !== null ? `${this.dir > 0 ? "/" : "?"}${this.input}▏` : this.message || (this.query ? `${this.dir > 0 ? "/" : "?"}${this.query}` : "");
    const where = this.cursor && this.total ? `${this.cursor.row + 1}/${this.total}` : "…";
    return { mode, left, where: `${this.count}${this.pending}  ${where}`.trim() };
  }
}

export default class CopyModeMod extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (!p.overlay) {
      // The shown copy: waits for keys.json commands.
      cx.spawn(async () => {
        for (;;) {
          const c = await nextCommand();
          try {
            if (c === "enter") enter();
            else if (c.startsWith("key-") && active) active.press(keyEvent(c.slice(4)));
          } catch (e) {
            console.warn(`copy-mode ${c}: ${e?.message ?? e}`);
          }
        }
      });
      return;
    }
    this.overlay = p.overlay;
    this.cm = new CopyMode(p.terminal);
    this.cx = cx;
    active = this;
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(50, () => this.handle.focus());
    cx.timer.after(600, () => this.handle.focus());
    // Start at the program's cursor: select it, then read where the selection landed.
    run("terminal.select", { terminal: p.terminal });
    let tries = 0;
    const poll = () => {
      const t = terminals().find((x) => x.address === p.terminal);
      const end = t?.selection?.end;
      if (end) {
        const buf = this.cm.buffer();
        this.cm.cursor = buf ? m.clamp(buf, end) : end;
        this.cm.want = this.cm.cursor.col;
        this.cm.buf = null;
        this.cm.show();
        cx.notify();
      } else if (++tries < 40) cx.timer.after(25, poll);
      else closeOverlay(this.overlay);
    };
    cx.timer.after(0, poll);
  }

  async close() {
    if (!this.cm) return;
    if (active === this) active = null;
    run("terminal.clear_selection", { terminal: this.cm.terminal });
    run("terminal.scroll", { terminal: this.cm.terminal, to: "bottom" });
  }

  onKey(e, cx) {
    cx.stop_propagation();
    this.press(e);
  }

  press(e) {
    const r = this.cm.key(e);
    this.cm.buf = null; // reread next key: output may have arrived
    if (r === "exit") closeOverlay(this.overlay);
    else this.cx.notify();
  }

  render() {
    if (!this.cm) {
      try { viewport = globalThis.window?.viewport_size?.() ?? viewport; } catch { /* not in a render */ }
      return div();
    }
    const t = theme();
    const s = this.cm.status();
    return h_flex().id("copy-mode").track_focus(this.handle).on_key_down((e, cx) => this.onKey(e, cx))
      .size_full().px(4).gap(8).items_center().rounded(7).border_1().border_color(t.accent).bg(t.popover)
      .text_size(12).font_family(MONO).text_color(t.foreground)
      .child(div().flex_none().px(6).py(1).rounded(4).bg(this.cm.mode ? t.accent : t.solid).text_color(t.solid_foreground).font_semibold().child(s.mode))
      .child(div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_color(this.cm.input !== null ? t.foreground : t.dim).child(s.left))
      .child(div().flex_none().pr(4).text_color(t.dim).child(s.where));
  }
}
