import { test, expect } from "bun:test";
import { empty, record, lastTab, lastSpace } from "../model.js";

const yes = () => true;

test("last tab is per space", () => {
  const h = empty();
  record(h, { space: "s1", tab: "a", pane: "p1" });
  record(h, { space: "s1", tab: "b", pane: "p2" });
  record(h, { space: "s2", tab: "x", pane: "p9" });
  expect(lastTab(h, { space: "s1", tab: "b" }, yes)).toBe("a");
  expect(lastTab(h, { space: "s2", tab: "x" }, yes)).toBeNull();
  // Toggling back and forth.
  record(h, { space: "s1", tab: "a", pane: "p1" });
  expect(lastTab(h, { space: "s1", tab: "a" }, yes)).toBe("b");
});

test("repeated samples don't lose the previous one", () => {
  const h = empty();
  record(h, { space: "s", tab: "a", pane: "p1" });
  record(h, { space: "s", tab: "b", pane: "p2" });
  record(h, { space: "s", tab: "b", pane: "p2" });
  expect(lastTab(h, { space: "s", tab: "b" }, yes)).toBe("a");
});

test("last space toggles and skips closed ones", () => {
  const h = empty();
  record(h, { space: "s1", tab: "a" });
  record(h, { space: "s2", tab: "x" });
  expect(lastSpace(h, { space: "s2" }, yes)).toBe("s1");
  expect(lastSpace(h, { space: "s2" }, () => false)).toBeNull();
  record(h, { space: "s1", tab: "a" });
  expect(lastSpace(h, { space: "s1" }, yes)).toBe("s2");
});
