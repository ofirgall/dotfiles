import { describe, expect, test } from "bun:test";
import {
  cachedBuffer, charClass, clamp, firstNonBlank, lineEnd, rowChars, rowText, search, wordBack, wordEnd, wordForward,
} from "../motions.js";

// Rows as terminalRows returns them, padded to `w` columns; a trailing "\" marks a wrapped row.
function buffer(lines, w = 20) {
  const rows = lines.map((l) => {
    const wrapped = l.endsWith("\\");
    const text = wrapped ? l.slice(0, -1) : l;
    const cells = [...text].map((ch) => ({ text: ch === " " ? "" : ch, wide: /[一-鿿]/u.test(ch) }));
    let cols = cells.reduce((n, c) => n + (c.wide ? 2 : 1), 0);
    while (cols++ < w) cells.push({ text: "", wide: false });
    return { cells, wrapped };
  });
  return cachedBuffer((from, count) => ({ total: rows.length, rows: rows.slice(from, from + count) }), rows.length);
}
const at = (row, col) => ({ row, col });

describe("rowChars", () => {
  test("puts a null after each wide character", () => {
    expect(rowChars({ cells: [{ text: "a" }, { text: "中", wide: true }, { text: "b" }], wrapped: true }))
      .toEqual({ chars: ["a", "中", null, "b"], wrapped: true });
  });
});

describe("charClass", () => {
  test("blank, word and punctuation; big folds the last two", () => {
    expect([charClass(""), charClass(" "), charClass("a"), charClass("_"), charClass("é"), charClass("."), charClass(".", true)])
      .toEqual([0, 0, 1, 1, 1, 2, 1]);
  });
});

describe("w", () => {
  const b = buffer(["foo.bar  baz", "", "  qux"]);
  test("stops at punctuation, then words", () => {
    expect(wordForward(b, at(0, 0))).toEqual(at(0, 3));
    expect(wordForward(b, at(0, 3))).toEqual(at(0, 4));
    expect(wordForward(b, at(0, 4))).toEqual(at(0, 9));
  });
  test("W skips punctuation", () => expect(wordForward(b, at(0, 0), true)).toEqual(at(0, 9)));
  test("crosses lines to the next word", () => expect(wordForward(b, at(0, 9))).toEqual(at(2, 2)));
  test("stays put after the last word", () => expect(wordForward(b, at(2, 2))).toEqual(at(2, 2)));
  test("a hard line break splits words, a wrapped row doesn't", () => {
    expect(wordForward(buffer(["ab", "cd"], 2), at(0, 0))).toEqual(at(1, 0));
    expect(wordForward(buffer(["ab\\", "cd ef"], 2), at(0, 0))).toEqual(at(1, 3));
  });
});

describe("b and e", () => {
  const b = buffer(["foo.bar  baz", "  qux"]);
  test("b goes to the word start, then the previous word", () => {
    expect(wordBack(b, at(0, 11))).toEqual(at(0, 9));
    expect(wordBack(b, at(0, 9))).toEqual(at(0, 4));
    expect(wordBack(b, at(0, 4))).toEqual(at(0, 3));
    expect(wordBack(b, at(1, 2))).toEqual(at(0, 9));
    expect(wordBack(b, at(0, 0))).toEqual(at(0, 0));
  });
  test("B skips punctuation", () => expect(wordBack(b, at(0, 9), true)).toEqual(at(0, 0)));
  test("e goes to the word end, then the next one", () => {
    expect(wordEnd(b, at(0, 0))).toEqual(at(0, 2));
    expect(wordEnd(b, at(0, 2))).toEqual(at(0, 3));
    expect(wordEnd(b, at(0, 7))).toEqual(at(0, 11));
    expect(wordEnd(b, at(0, 11))).toEqual(at(1, 4));
  });
  test("E skips punctuation", () => expect(wordEnd(b, at(0, 0), true)).toEqual(at(0, 6)));
});

describe("line motions", () => {
  const b = buffer(["  hello  "]);
  test("^ and $ skip blanks", () => {
    expect(firstNonBlank(b, at(0, 5))).toEqual(at(0, 2));
    expect(lineEnd(b, at(0, 0))).toEqual(at(0, 6));
  });
  test("clamp keeps off a wide character's right half and inside the buffer", () => {
    const w = buffer(["a中b"]);
    expect(clamp(w, at(0, 2))).toEqual(at(0, 1));
    expect(clamp(w, at(5, 99))).toEqual(at(0, 19));
  });
});

describe("search", () => {
  const b = buffer(["error one", "fine", "Error two", "a中error"]);
  test("rowText maps string index to columns past wide characters", () => {
    const { text, cols } = rowText(b, 3);
    expect(text.slice(0, 7)).toBe("a中error");
    expect(cols[2]).toBe(3);
  });
  test("forward from the cursor, smartcase, wrapping", () => {
    expect(search(b, at(0, 0), "error")).toEqual(at(2, 0));
    expect(search(b, at(2, 0), "error")).toEqual(at(3, 3));
    expect(search(b, at(3, 3), "error")).toEqual(at(0, 0));
    expect(search(b, at(0, 0), "Error")).toEqual(at(2, 0));
    expect(search(b, at(2, 0), "Error")).toEqual(at(2, 0));
  });
  test("backward", () => {
    expect(search(b, at(2, 0), "error", -1)).toEqual(at(0, 0));
    expect(search(b, at(0, 0), "error", -1)).toEqual(at(3, 3));
  });
  test("no match gives null", () => expect(search(b, at(0, 0), "nope")).toBeNull());
});
