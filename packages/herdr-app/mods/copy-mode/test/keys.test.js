import { beforeEach, describe, expect, mock, test } from "bun:test";

// The host modules main.js imports, enough for CopyMode: a fake screen and a log of what it ran.
let rows = [];
let ran = [];
mock.module("herdr", () => ({
  run: (name, args) => ran.push({ name, ...args }),
  terminalRows: (_t, from, count) => ({
    total: rows.length,
    rows: rows.slice(from, from + count).map((l) => ({ cells: [...l.padEnd(30)].map((ch) => ({ text: ch === " " ? "" : ch })), wrapped: false })),
  }),
  panes: () => [],
  closeOverlay() {}, focused() {}, nextCommand() {}, openOverlay() {}, props() {}, terminals: () => [], theme: () => ({}),
}));
mock.module("gpui-kit", () => ({ View: class {}, div() {} }));
mock.module("gpui-base", () => ({ h_flex() {} }));
const { CopyMode } = await import("../main.js");

// Presses keys as vim spells them ("<esc>", "<space>", "<cr>", "<c-d>") and returns what it copied.
function press(cm, keys) {
  const named = { esc: "escape", space: "space", cr: "enter" };
  let result = null;
  for (const [, tag, ch] of keys.matchAll(/<([^>]+)>|(.)/gu)) {
    const ctrl = tag?.startsWith("c-");
    const key = tag ? (ctrl ? tag.slice(2) : named[tag]) : ch;
    const key_char = tag ? (key === "space" ? " " : undefined) : ch;
    result = cm.key({ key, key_char, modifiers: { control: ctrl } }) ?? result;
  }
  return result;
}
// The text the last terminal.copy took, from the selection run before it.
function copied() {
  const i = ran.findLastIndex((r) => r.name === "terminal.copy");
  if (i < 0) return null;
  const s = ran.slice(0, i).findLast((r) => r.name === "terminal.select");
  const [a, b] = s.at.row < s.to.row || (s.at.row === s.to.row && s.at.col <= s.to.col) ? [s.at, s.to] : [s.to, s.at];
  if (s.mode === "line") return rows.slice(a.row, b.row + 1).join("\n");
  const out = [];
  for (let r = a.row; r <= b.row; r++) out.push(rows[r].padEnd(30).slice(r === a.row ? a.col : 0, r === b.row ? b.col + 1 : undefined));
  return out.join("\n");
}

function fresh(lines, at = { row: 0, col: 0 }) {
  rows = lines;
  ran = [];
  const cm = new CopyMode("t1");
  cm.cursor = at;
  return cm;
}

const TEXT = ['say "hi there" (a (b) c) foo,bar', "foobar foo end", "", "last line"];

describe("operator y", () => {
  const cases = [
    ["yiw", "say"],
    ["yaw", "say "],
    ['f"yi"', "hi there"],
    ['ya"', '"hi there"'],
    ["f(yi(", "a (b) c"],
    ["f(;ya)", "(b)"],
    ["yt(", 'say "hi there" '],
    ["2f yf(", ' there" ('],
    ["yw", "say "],
    ["y2w", 'say "'],
    ["$yb", "ba"],
    ["y$", 'say "hi there" (a (b) c) foo,bar'],
    ["jwy$", "foo end"],
    ["jwwyw", "end"],
    ["ye", "say"],
    ["f(y%", "(a (b) c)"],
    ["yy", TEXT[0]],
    ["Y", TEXT[0]],
    ["2yy", TEXT.slice(0, 2).join("\n")],
    ["yj", TEXT.slice(0, 2).join("\n")],
    ["<cr>", TEXT[0]],
  ];
  for (const [keys, want] of cases) test(keys, () => {
    const cm = fresh(TEXT);
    expect(press(cm, keys)).toBe("exit");
    expect(copied()).toBe(want);
  });
});

describe("visual", () => {
  test("space starts a selection like v", () => {
    const cm = fresh(TEXT);
    press(cm, "<space>e");
    expect(cm.mode).toBe("cell");
    expect(press(cm, "y")).toBe("exit");
    expect(copied()).toBe("say");
  });
  test("space again ends it", () => {
    const cm = fresh(TEXT);
    press(cm, "<space><space>");
    expect(cm.mode).toBe(null);
  });
  test("text objects select in visual", () => {
    const cm = fresh(TEXT);
    press(cm, "f(lvi(");
    press(cm, "y");
    expect(copied()).toBe("a (b) c");
  });
  test("V with Y copies lines", () => {
    const cm = fresh(TEXT);
    press(cm, "vjY");
    expect(copied()).toBe(TEXT.slice(0, 2).join("\n"));
  });
});

describe("motions", () => {
  const at = (cm) => [cm.cursor.row, cm.cursor.col];
  test("f F t T ; ,", () => {
    const cm = fresh(TEXT);
    press(cm, "fe"); expect(at(cm)).toEqual([0, 10]);
    press(cm, "F "); expect(at(cm)).toEqual([0, 7]);
    press(cm, "t("); expect(at(cm)).toEqual([0, 14]);
    press(cm, ";"); expect(at(cm)).toEqual([0, 17]);
    press(cm, ","); expect(at(cm)).toEqual([0, 16]);
    press(cm, "2fo"); expect(at(cm)).toEqual([0, 27]);
  });
  test("* and # find the whole word", () => {
    const cm = fresh(TEXT, { row: 0, col: 26 });
    press(cm, "*"); expect(at(cm)).toEqual([1, 7]);
    press(cm, "n"); expect(at(cm)).toEqual([0, 25]);
    press(cm, "#"); expect(at(cm)).toEqual([1, 7]);
    expect(cm.status().left).toBe("?foo");
  });
  test("{ } % ge + - _ | and counted gg", () => {
    const cm = fresh(TEXT);
    press(cm, "}"); expect(at(cm)).toEqual([2, 0]);
    press(cm, "{"); expect(at(cm)).toEqual([0, 0]);
    press(cm, "f(%"); expect(at(cm)).toEqual([0, 23]);
    press(cm, "ge"); expect(at(cm)).toEqual([0, 22]);
    press(cm, "+"); expect(at(cm)).toEqual([1, 0]);
    press(cm, "-"); expect(at(cm)).toEqual([0, 0]);
    press(cm, "5|"); expect(at(cm)).toEqual([0, 4]);
    press(cm, "4gg"); expect(at(cm)).toEqual([3, 0]);
    press(cm, "gg"); expect(at(cm)).toEqual([0, 0]);
  });
  test("Esc drops a half-typed command, then leaves", () => {
    const cm = fresh(TEXT);
    press(cm, "y");
    expect(cm.status().where).toStartWith("y");
    expect(press(cm, "<esc>")).toBe(null);
    expect(press(cm, "w")).toBe(null);
    expect(at(cm)).toEqual([0, 4]);
    expect(press(cm, "<esc>")).toBe("exit");
  });
});
