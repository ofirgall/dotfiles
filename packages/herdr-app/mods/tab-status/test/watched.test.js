import { test, expect } from "bun:test";
import { watchedTabs } from "../status.js";

test("a tab is watched when one of its panes' terminals is", () => {
  const panes = [{ tab: "a", terminal: "t1" }, { tab: "a", terminal: "t2" }, { tab: "b", terminal: "t3" }, { tab: "c" }];
  expect([...watchedTabs(["t2"], panes)]).toEqual(["a"]);
  expect(watchedTabs(null, panes).size).toBe(0);
  expect(watchedTabs(["t9"], panes).size).toBe(0);
});
