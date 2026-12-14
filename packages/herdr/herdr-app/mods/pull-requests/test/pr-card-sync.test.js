import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";

for (const file of ["pr-peek.js", "pr-card.js", "hover.js", "status-mark.js", "motion.js"]) {
  test(`${file} is a byte-identical copy of tree-sidebar/${file}`, () => {
    const mine = readFileSync(new URL(`../${file}`, import.meta.url));
    const theirs = readFileSync(new URL(`../../tree-sidebar/${file}`, import.meta.url));
    expect(mine.equals(theirs)).toBe(true);
  });
}
