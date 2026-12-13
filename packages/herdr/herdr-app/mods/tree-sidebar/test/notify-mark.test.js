import { test, expect } from "bun:test";
import { watchedSpaces } from "../notify-mark.js";

test("a space is marked when one of its terminals is watched", () => {
  const spaces = [{ id: "s1", tabs: [{ id: "a" }] }, { id: "s2", tabs: [{ id: "b" }] }];
  const panes = [{ tab: "a", terminal: "t1" }, { tab: "b", terminal: "t2" }, { tab: "b", terminal: null }];
  expect([...watchedSpaces(["t2"], panes, spaces)]).toEqual(["s2"]);
  expect(watchedSpaces(null, panes, spaces).size).toBe(0);
  expect(watchedSpaces(["t9"], panes, spaces).size).toBe(0);
});
