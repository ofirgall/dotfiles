import { describe, expect, test } from "bun:test";
import { readFileSync } from "fs";
import { offsetsFor } from "../flip.js";

const sizes = { a: 10, b: 20, c: 30 };
const size = (id) => sizes[id];

describe("offsetsFor", () => {
  test("same order, or only additions and removals: nothing moves", () => {
    expect(offsetsFor(["a", "b", "c"], ["a", "b", "c"], size)).toBeNull();
    expect(offsetsFor(["a", "b", "c"], ["a", "c"], size)).toBeNull();
    expect(offsetsFor(["a", "c"], ["a", "x", "c"], size)).toBeNull();
  });

  test("a swap: each item starts at its old place", () => {
    // old: a@0 b@10 c@30; new: b@0 a@20 c@30
    expect([...offsetsFor(["a", "b", "c"], ["b", "a", "c"], size)]).toEqual([["b", 10], ["a", -20]]);
  });

  test("the gap counts, an unknown size counts as 0", () => {
    // old: a@0 b@14 c@38; new: c@0 a@34 b@48
    expect(Object.fromEntries(offsetsFor(["a", "b", "c"], ["c", "a", "b"], size, 4))).toEqual({ c: 38, a: -34, b: -34 });
    // old: x@0 a@0 (x unknown); new: a@0 x@10, so only x moves.
    expect(Object.fromEntries(offsetsFor(["x", "a"], ["a", "x"], size))).toEqual({ x: -10 });
  });
});

test("tab-status/flip.js is a byte-identical copy", () => {
  expect(readFileSync(new URL("../../tab-status/flip.js", import.meta.url), "utf8"))
    .toBe(readFileSync(new URL("../flip.js", import.meta.url), "utf8"));
});
