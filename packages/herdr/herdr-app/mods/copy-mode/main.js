// alt-c (keys.json): a vim-style copy mode over the focused terminal's screen and history.
// hjkl 0 ^ $ | _ + - w b e W B E ge gE { } % gg G H M L ctrl-u/d/f/b, f F t T ; , finds on the line,
// / ? n N * # search. v or space / V select, o swaps ends, i/a text objects (iw aW i" a( iB …) in
// visual. y copies the selection; outside visual y is vim's operator (yy, yw, y$, yiw, yt), Y and
// Enter copy lines. Copying exits; Esc/q leaves. A count prefix repeats a motion (3w, 2fx, 3yy).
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
// terminal.select takes `cursor` (drawn apart from the selection) from Herdr builds that know it;
// older ones refuse the argument, and the cursor is a one-cell selection there.
let markCursor = true;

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

// Motions an operator takes whole lines of, and charwise ones that include the cell they land on.
const LINEWISE = new Set(["j", "k", "gg", "G", "H", "M", "L", "ctrl-d", "ctrl-u", "ctrl-f", "ctrl-y", "+", "-", "_"]);
const INCLUSIVE = new Set(["e", "E", "ge", "gE", "$", "%"]);
// Motions that keep the column j/k aim for.
const KEEP_WANT = new Set(["j", "k", "ctrl-d", "ctrl-u", "ctrl-f", "ctrl-y"]);
const MOTIONS = "hjklwbeWBE0^$GHMLnN%{}+-_|";
const FINDS = new Set(["f", "F", "t", "T"]);
const REVERSE = { f: "F", F: "f", t: "T", T: "t" };

export class CopyMode {
  constructor(terminal) {
    this.terminal = terminal;
    this.cursor = null; // set once the selection reports the program's cursor
    this.anchor = null; // visual mode start
    this.mode = null; // null | "cell" | "line"
    this.want = 0; // column j/k aim for
    this.count = "";
    this.op = ""; // "y" waiting for its motion or text object
    this.opCount = 1;
    this.pending = ""; // "g", f F t T waiting for a char, or i/a waiting for an object
    this.lastFind = null; // { kind, ch } for ; and ,
    this.input = null; // the search being typed
    this.query = "";
    this.dir = 1;
    this.searchOpts = {}; // { whole, exact } for * and #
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

  // The selection, with the cursor as its moving end drawn in the cursor color.
  show() {
    const c = this.cursor;
    if (!c) return;
    const args = this.mode
      ? { terminal: this.terminal, at: this.anchor, to: c, mode: this.mode }
      : { terminal: this.terminal, at: c, to: c, mode: "cell" };
    if (markCursor) {
      try { run("terminal.select", { ...args, cursor: true }); return; } catch { markCursor = false; }
    }
    run("terminal.select", args);
  }

  // Where a motion lands from the cursor, or null (a search or f/t that found nothing).
  // `counted` tells 12G and 12gg (line 12) from G and gg.
  target(buf, motion, n, counted) {
    let c = this.cursor;
    if (typeof motion === "object") return m.findChar(buf, c, motion.kind, motion.ch, n, motion.skip);
    const line = (row) => m.firstNonBlank(buf, m.clamp(buf, { row, col: 0 }));
    switch (motion) {
      case "gg": return counted ? line(n - 1) : m.clamp(buf, { row: 0, col: 0 });
      case "G": return counted ? line(n - 1) : m.clamp(buf, { row: buf.total - 1, col: 0 });
      case "|": return m.clamp(buf, { row: c.row, col: n - 1 });
      case "%": return m.matchPair(buf, c);
      case "_": return line(c.row + n - 1);
      case "$": return m.lineEnd(buf, m.clamp(buf, { row: c.row + n - 1, col: 0 }));
    }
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
        case "+": c = line(c.row + 1); break;
        case "-": c = line(c.row - 1); break;
        case "w": case "W": c = m.wordForward(buf, c, motion === "W"); break;
        case "b": case "B": c = m.wordBack(buf, c, motion === "B"); break;
        case "e": case "E": c = m.wordEnd(buf, c, motion === "E"); break;
        case "ge": case "gE": c = m.wordEndBack(buf, c, motion === "gE"); break;
        case "{": c = m.paragraph(buf, c, -1); break;
        case "}": c = m.paragraph(buf, c, 1); break;
        case "0": c = m.lineStart(c); break;
        case "^": c = m.firstNonBlank(buf, c); break;
        case "H": c = line(v.top); break;
        case "M": c = line(v.top + Math.floor((v.len - 1) / 2)); break;
        case "L": c = line(v.top + v.len - 1); break;
        case "ctrl-d": c = m.clamp(buf, { row: c.row + half, col: this.want }); break;
        case "ctrl-u": c = m.clamp(buf, { row: c.row - half, col: this.want }); break;
        case "ctrl-f": c = m.clamp(buf, { row: c.row + v.len, col: this.want }); break;
        case "ctrl-y": c = m.clamp(buf, { row: c.row - v.len, col: this.want }); break;
        case "n": case "N": {
          const hit = m.search(buf, c, this.query, motion === "n" ? this.dir : -this.dir, this.searchOpts);
          if (!hit) { this.message = this.query ? `not found: ${this.query}` : ""; return null; }
          c = hit;
          break;
        }
        default: return null;
      }
    }
    return c;
  }

  // Runs a motion: moves the cursor, or with y pending copies what it covers.
  motion(buf, motion, n, counted = false) {
    if (this.op) return this.yankMotion(buf, motion, n, counted);
    const c = this.target(buf, motion, n, counted);
    if (!c) return null;
    const moved = !posEq(c, this.cursor);
    this.cursor = c;
    if (!KEEP_WANT.has(motion)) this.want = c.col;
    if (moved) this.show();
    return null;
  }

  // y{motion}: the text from the cursor to where the motion lands, as vim's operators take it.
  yankMotion(buf, motion, n, counted) {
    const t = this.target(buf, motion, n, counted);
    this.op = "";
    if (!t) return null;
    const from = this.cursor;
    if (LINEWISE.has(motion)) return this.copy(from, t, "line");
    let [a, b] = m.before(t, from) ? [t, from] : [from, t];
    const inclusive = typeof motion === "object" ? motion.kind === "f" || motion.kind === "t" : INCLUSIVE.has(motion);
    if (!inclusive) {
      if (posEq(a, b)) return null;
      // An exclusive motion onto the start of a later line (yw on a line's last word) stops at the
      // end of the line before, not on its break.
      // Blank rows between are left out too.
      if (b.row > a.row && !buf.row(b.row - 1)?.wrapped && b.col <= m.firstNonBlank(buf, b).col) {
        let r = b.row - 1;
        while (r > a.row && m.blankRow(buf, r)) r--;
        b = m.lineEnd(buf, { row: r, col: 0 });
      } else b = m.nextCell(buf, b, -1) ?? b;
    }
    return this.copy(a, b, "cell");
  }

  copy(at, to, mode) {
    run("terminal.select", { terminal: this.terminal, at, to, mode });
    run("terminal.copy");
    return "exit";
  }

  // yy, Y, Enter: n lines from the cursor's.
  yankLines(buf, n) {
    return this.copy(this.cursor, m.clamp(buf, { row: this.cursor.row + n - 1, col: 0 }), "line");
  }

  // iw, a(, i" …: with y pending copies it, in visual mode selects it.
  object(buf, kind, obj) {
    const o = m.textObject(buf, this.cursor, kind, obj);
    if (this.op) {
      this.op = "";
      return o ? this.copy(o.start, o.end, "cell") : null;
    }
    if (!o || !this.mode) return null;
    this.anchor = o.start;
    this.cursor = o.end;
    this.want = o.end.col;
    this.mode = "cell";
    this.show();
    return null;
  }

  // * and #: the word under the cursor, whole and case-sensitive.
  star(buf, dir, n) {
    this.op = "";
    const o = m.textObject(buf, this.cursor, "i", "w");
    if (!o || m.charClass(buf.row(o.start.row)?.chars[o.start.col]) !== 1) { this.message = "no word under cursor"; return null; }
    this.query = m.textBetween(buf, o.start, o.end);
    this.searchOpts = { whole: true, exact: true };
    this.dir = dir;
    this.cursor = o.start; // so # skips the word itself
    return this.motion(buf, "n", n);
  }

  toggleVisual(mode) {
    this.op = "";
    if (this.mode === mode) this.mode = null;
    else { if (!this.mode) this.anchor = this.cursor; this.mode = mode; }
    this.show();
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
        this.searchOpts = {};
        return this.motion(buf, "n", 1);
      } else if (e.key === "backspace") {
        if (this.input === "") this.input = null;
        else this.input = this.input.slice(0, -1);
      } else if (ch) this.input += ch;
      return null;
    }

    // Esc first drops a half-typed command.
    if (e.key === "escape" && (this.count || this.op || this.pending)) {
      this.count = ""; this.op = ""; this.pending = "";
      return null;
    }

    const counted = this.count !== "" || (this.op !== "" && this.opCount > 1);
    const n = Math.max(1, Number(this.count) || 1) * (this.op ? this.opCount : 1);
    const pending = this.pending;
    this.pending = "";

    // f F t T and i/a take the next key as it is, digits included.
    if (FINDS.has(pending)) {
      this.count = "";
      if (!ch) { this.op = ""; return null; }
      this.lastFind = { kind: pending, ch };
      return this.motion(buf, { kind: pending, ch }, n);
    }
    if (pending === "i" || pending === "a") {
      this.count = "";
      if (!ch) { this.op = ""; return null; }
      return this.object(buf, pending, ch);
    }

    if (ch && /[0-9]/.test(ch) && (ch !== "0" || this.count)) { this.count += ch; return null; }
    const typed = this.count; // kept for the key after g, f F t T
    this.count = "";

    if (pending === "g") {
      if (ch === "g" || ch === "e" || ch === "E") return this.motion(buf, `g${ch}`, n, counted);
      this.op = "";
      return null;
    }

    if (mods.control) {
      const k = { d: "ctrl-d", u: "ctrl-u", f: "ctrl-f", b: "ctrl-y", y: "ctrl-y", c: "exit" }[e.key];
      if (k === "exit") return "exit";
      if (k) return this.motion(buf, k, n);
      return null;
    }

    const arrow = { left: "h", right: "l", down: "j", up: "k", home: "0", end: "$", pageup: "ctrl-y", pagedown: "ctrl-f" }[e.key];
    if (arrow) return this.motion(buf, arrow, n);
    if (e.key === "escape") {
      if (this.mode) { this.mode = null; this.show(); return null; }
      return "exit";
    }
    if (e.key === "enter") return this.mode ? this.copy(this.anchor, this.cursor, this.mode) : this.yankLines(buf, n);
    if (e.key === "space") { this.toggleVisual("cell"); return null; }
    switch (ch) {
      case "q": return "exit";
      case "y":
        if (this.mode) return this.copy(this.anchor, this.cursor, this.mode);
        if (this.op === "y") { this.op = ""; return this.yankLines(buf, n); }
        this.op = "y";
        this.opCount = n;
        return null;
      case "Y":
        if (this.mode) return this.copy(this.anchor, this.cursor, "line");
        return this.yankLines(buf, n);
      case "g": case "f": case "F": case "t": case "T": this.pending = ch; this.count = typed; return null;
      case ";": case ",":
        if (!this.lastFind) { this.op = ""; return null; }
        return this.motion(buf, { kind: ch === ";" ? this.lastFind.kind : REVERSE[this.lastFind.kind], ch: this.lastFind.ch, skip: true }, n);
      case "i": case "a":
        if (this.op || this.mode) this.pending = ch;
        return null;
      case "v": case " ": this.toggleVisual("cell"); return null;
      case "V": this.toggleVisual("line"); return null;
      case "o":
        if (this.mode) { [this.anchor, this.cursor] = [this.cursor, this.anchor]; this.want = this.cursor.col; this.show(); }
        return null;
      case "/": case "?": this.op = ""; this.input = ""; this.dir = ch === "/" ? 1 : -1; return null;
      case "*": case "#": return this.star(buf, ch === "*" ? 1 : -1, n);
      case null: case undefined: return null;
      default:
        if (MOTIONS.includes(ch)) return this.motion(buf, ch, n, counted);
        this.op = "";
        return null;
    }
  }

  // The status line: mode, search prompt or message, and where the cursor is.
  status() {
    const mode = this.mode === "line" ? "V-LINE" : this.mode ? "VISUAL" : "COPY";
    const left = this.input !== null ? `${this.dir > 0 ? "/" : "?"}${this.input}▏` : this.message || (this.query ? `${this.dir > 0 ? "/" : "?"}${this.query}` : "");
    const where = this.cursor && this.total ? `${this.cursor.row + 1}/${this.total}` : "…";
    return { mode, left, where: `${this.op}${this.count}${this.pending}  ${where}`.trim() };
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
