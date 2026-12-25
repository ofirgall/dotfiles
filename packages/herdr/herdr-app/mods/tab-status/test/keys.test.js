import { describe, expect, test } from "bun:test";
import { parseCommand, keyAction } from "../keys.js";

const chat = (terminal) => ({ chat: { terminal } });
const items = [chat("t1"), chat("t2"), { tab: { id: "sh" } }];
const press = (name, pills = { items, selected: 1 }) => keyAction(parseCommand(name), pills);
const focus = (terminal) => ["agent.focus", { terminal }];

describe("parseCommand", () => {
  test("the tab keys, tab-0 the tenth", () => {
    expect(parseCommand("tab-3")).toEqual({ type: "tab", n: 3 });
    expect(parseCommand("tab-0")).toEqual({ type: "tab", n: 10 });
    expect(parseCommand("next-tab")).toEqual({ type: "next-tab" });
    expect(parseCommand("prev-tab")).toEqual({ type: "prev-tab" });
  });
  test("anything else: null", () => {
    for (const name of ["tab-10", "tab-", "next-agent", "", null]) expect(parseCommand(name)).toBeNull();
    expect(keyAction(null, null)).toBeNull();
  });
});

describe("with pills", () => {
  test("tab-N picks the Nth pill: a chat or a shell", () => {
    expect(press("tab-1")).toEqual(focus("t1"));
    expect(press("tab-3")).toEqual(["tab.select", { id: "sh" }]);
  });
  test("a missing pill: nothing", () => {
    expect(press("tab-7")).toBeNull();
    expect(press("tab-0")).toBeNull();
  });
  test("tab-0 picks the tenth", () => {
    const ten = { items: Array.from({ length: 11 }, (_, i) => chat(`t${i + 1}`)), selected: 0 };
    expect(press("tab-0", ten)).toEqual(focus("t10"));
  });
  test("next / prev step the pills, the shell included, wrapping", () => {
    expect(press("next-tab")).toEqual(["tab.select", { id: "sh" }]);
    expect(press("prev-tab")).toEqual(focus("t1"));
    expect(press("next-tab", { items, selected: 2 })).toEqual(focus("t1"));
    expect(press("prev-tab", { items, selected: 0 })).toEqual(["tab.select", { id: "sh" }]);
  });
  test("none selected: the first or the last", () => {
    expect(press("next-tab", { items, selected: -1 })).toEqual(focus("t1"));
    expect(press("prev-tab", { items, selected: -1 })).toEqual(["tab.select", { id: "sh" }]);
  });
});

describe("no pills: the space's tabs", () => {
  test("Nth, next and previous tab", () => {
    for (const pills of [null, { items: [], selected: -1 }]) {
      expect(press("tab-2", pills)).toEqual(["tab.select", { index: 2 }]);
      expect(press("tab-0", pills)).toEqual(["tab.select", { index: 10 }]);
      expect(press("next-tab", pills)).toEqual(["tab.next"]);
      expect(press("prev-tab", pills)).toEqual(["tab.prev"]);
    }
  });
});
