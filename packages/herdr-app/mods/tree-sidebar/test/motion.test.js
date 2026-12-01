import { describe, expect, test } from "bun:test";
import { SAND, DOTS, staggered } from "../motion.js";

describe("motion", () => {
  test("the TUI's frame counts", () => {
    expect(SAND.length).toBe(45);
    expect(DOTS.length).toBe(8);
  });
  test("staggered rotates the same frames and is stable per key", () => {
    const a = staggered(SAND, "s1:t2:p3");
    expect([...a].sort()).toEqual([...SAND].sort());
    expect(staggered(SAND, "s1:t2:p3")).toEqual(a);
    const rotations = SAND.map((_, i) => SAND.slice(i).concat(SAND.slice(0, i)).join(""));
    expect(rotations).toContain(a.join(""));
  });
  test("no key keeps the order", () => expect(staggered(DOTS, null)).toBe(DOTS));
});
