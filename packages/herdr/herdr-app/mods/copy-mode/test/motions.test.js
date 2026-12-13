import { describe, expect, test } from "bun:test";
import {
  cachedBuffer, charClass, clamp, findChar, firstNonBlank, lineEnd, matchPair, paragraph, rowChars, rowText, search,
  textBetween, textObject, wordBack, wordEnd, wordEndBack, wordForward,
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

describe("ge", () => {
  const b = buffer(["foo.bar  baz", "qux"]);
  test("ends of earlier words, across lines", () => {
    expect(wordEndBack(b, at(0, 10))).toEqual(at(0, 6));
    expect(wordEndBack(b, at(0, 6))).toEqual(at(0, 3));
    expect(wordEndBack(b, at(1, 1))).toEqual(at(0, 11));
    expect(wordEndBack(b, at(0, 5), true)).toEqual(at(0, 5));
  });
});

describe("f F t T", () => {
  const b = buffer(["a,b,c d"]);
  test("finds on the row, with counts", () => {
    expect(findChar(b, at(0, 0), "f", ",")).toEqual(at(0, 1));
    expect(findChar(b, at(0, 0), "f", ",", 2)).toEqual(at(0, 3));
    expect(findChar(b, at(0, 0), "f", " ")).toEqual(at(0, 5));
    expect(findChar(b, at(0, 0), "f", "z")).toBeNull();
    expect(findChar(b, at(0, 4), "F", ",")).toEqual(at(0, 3));
  });
  test("t stops short; a repeat skips the adjacent hit", () => {
    expect(findChar(b, at(0, 0), "t", ",")).toEqual(at(0, 0));
    expect(findChar(b, at(0, 0), "t", ",", 1, true)).toEqual(at(0, 2));
    expect(findChar(b, at(0, 4), "T", ",")).toEqual(at(0, 4));
    expect(findChar(b, at(0, 4), "T", ",", 1, true)).toEqual(at(0, 2));
  });
  test("t lands on a wide character's left half", () => {
    expect(findChar(buffer(["a中b"]), at(0, 0), "t", "b")).toEqual(at(0, 1));
  });
});

describe("{ }", () => {
  const b = buffer(["a", "b", "", "", "c", "d"]);
  test("blank rows between paragraphs, buffer edges at the ends", () => {
    expect(paragraph(b, at(0, 0), 1)).toEqual(at(2, 0));
    expect(paragraph(b, at(2, 0), 1)).toEqual(at(5, 0));
    expect(paragraph(b, at(5, 0), -1)).toEqual(at(3, 0));
    expect(paragraph(b, at(1, 0), -1)).toEqual(at(0, 0));
  });
});

describe("%", () => {
  const b = buffer(["f(a[1], {", "  x)}"]);
  test("jumps between partners, across rows", () => {
    expect(matchPair(b, at(0, 0))).toEqual(at(1, 3));
    expect(matchPair(b, at(1, 3))).toEqual(at(0, 1));
    expect(matchPair(b, at(0, 3))).toEqual(at(0, 5));
    expect(matchPair(b, at(0, 8))).toEqual(at(1, 4));
  });
});

describe("text objects", () => {
  const b = buffer(['say "hi there" (a (b) c)']);
  test("iw and aw", () => {
    expect(textObject(b, at(0, 1), "i", "w")).toEqual({ start: at(0, 0), end: at(0, 2) });
    expect(textObject(b, at(0, 1), "a", "w")).toEqual({ start: at(0, 0), end: at(0, 3) });
  });
  test("quotes, from inside or before them", () => {
    expect(textObject(b, at(0, 6), "i", '"')).toEqual({ start: at(0, 5), end: at(0, 12) });
    expect(textObject(b, at(0, 0), "a", '"')).toEqual({ start: at(0, 4), end: at(0, 13) });
  });
  test("brackets, nested and on the bracket", () => {
    expect(textObject(b, at(0, 16), "i", "(")).toEqual({ start: at(0, 16), end: at(0, 22) });
    expect(textObject(b, at(0, 19), "a", "b")).toEqual({ start: at(0, 18), end: at(0, 20) });
    expect(textObject(b, at(0, 23), "i", ")")).toEqual({ start: at(0, 16), end: at(0, 22) });
    expect(textObject(b, at(0, 0), "i", "(")).toBeNull();
  });
  test("textBetween joins rows", () => {
    expect(textBetween(buffer(["ab", "cd\\", "ef"], 2), at(0, 1), at(2, 0))).toBe("b\ncde");
  });
});

describe("whole-word search", () => {
  const b = buffer(["foobar foo", "Foo foo"]);
  test("skips partial and other-case hits", () => {
    expect(search(b, at(0, 0), "foo", 1, { whole: true, exact: true })).toEqual(at(0, 7));
    expect(search(b, at(0, 7), "foo", 1, { whole: true, exact: true })).toEqual(at(1, 4));
  });
});
