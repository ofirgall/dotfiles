import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";

test("doc.js is a byte-identical copy of tree-sidebar/doc.js", () => {
  const mine = readFileSync(new URL("../doc.js", import.meta.url));
  const theirs = readFileSync(new URL("../../tree-sidebar/doc.js", import.meta.url));
  expect(mine.equals(theirs)).toBe(true);
});
