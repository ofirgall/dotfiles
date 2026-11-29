import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

test("glyphs.js is a byte-identical copy of tree-sidebar/glyphs.js", () => {
  const mine = readFileSync(new URL("../glyphs.js", import.meta.url));
  const theirs = readFileSync(new URL("../../tree-sidebar/glyphs.js", import.meta.url));
  expect(mine.equals(theirs)).toBe(true);
});
