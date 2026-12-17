import { test, expect } from "bun:test";
import { tabReview } from "../status.js";

test("tabReview sums a tab's codediff labels", () => {
  const panes = [
    { tab: "a", terminal: "t1" }, { tab: "a", terminal: "t2" }, { tab: "b", terminal: "t3" }, { tab: "a", terminal: null },
  ];
  const labels = new Map([
    ["t1", { "codediff.left": "2", "codediff.total": "5" }],
    ["t2", { "codediff.left": "1", "codediff.total": "1" }],
    ["t3", { "codediff.left": "x" }],
  ]);
  expect(tabReview(panes, labels, "a")).toEqual({ left: 3, total: 6 });
  expect(tabReview(panes, labels, "b")).toBeNull();
});

import { resolveProps } from "../status.js";
test("fork_glyph prop", () => {
  expect(resolveProps({}).forkGlyph).toBe("\u{F402}");
  expect(resolveProps({ fork_glyph: " Y " }).forkGlyph).toBe("Y");
  expect(resolveProps({ fork_glyph: "" }).forkGlyph).toBe("");
  expect(resolveProps({ fork_glyph: 3 }).forkGlyph).toBe("\u{F402}");
});
