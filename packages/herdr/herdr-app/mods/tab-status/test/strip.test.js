import { test, expect, describe } from "bun:test";
import { pillPlan, foldedTabs, chatStatus } from "../strip.js";
import { mostUrgent } from "../glyphs.js";

const chats = [{ id: "a", terminal: "t1", title: "A" }, { id: "b", terminal: "t2", title: "B" }, { id: "c", terminal: "t3", title: "C" }];
const strip = { card: { id: "c1" }, chats, terminal: "t2", focus: "b" };
const tabs = [{ id: "tab1" }, { id: "tab2" }, { id: "tab3" }, { id: "tab4" }];
const panes = [{ tab: "tab1", terminal: "t1" }, { tab: "tab2", terminal: "t2" }, { tab: "tab3", terminal: "sh1" }, { tab: "tab4", terminal: "sh2" }, { tab: "tab4", terminal: "t3" }];

describe("pillPlan", () => {
  test("a chats strip for the focused terminal: one pill per chat, the focused one selected", () => {
    const p = pillPlan({ mode: "chats", strip, focusedTerminal: "t2", tabs, panes });
    expect(p.chats.map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(p.selected).toBe("b");
  });
  test("Spaces mode, no strip, empty strip: the space's tabs", () => {
    expect(pillPlan({ mode: "spaces", strip, focusedTerminal: "t2", tabs, panes })).toBeNull();
    expect(pillPlan({ mode: undefined, strip, focusedTerminal: "t2", tabs, panes })).toBeNull();
    expect(pillPlan({ mode: "chats", strip: null, focusedTerminal: "t2", tabs, panes })).toBeNull();
    expect(pillPlan({ mode: "chats", strip: { ...strip, chats: [] }, focusedTerminal: "t2", tabs, panes })).toBeNull();
  });
  test("a stale strip (another terminal is focused now, or its focus is not listed) falls back", () => {
    expect(pillPlan({ mode: "chats", strip, focusedTerminal: "sh1", tabs, panes })).toBeNull();
    expect(pillPlan({ mode: "chats", strip, focusedTerminal: null, tabs, panes })).toBeNull();
    expect(pillPlan({ mode: "chats", strip: { ...strip, focus: "zz" }, focusedTerminal: "t2", tabs, panes })).toBeNull();
  });
});

describe("foldedTabs", () => {
  test("tabs with no pane of a strip chat fold; a mixed tab does not", () => {
    expect(foldedTabs(strip, tabs, panes).map((t) => t.id)).toEqual(["tab3"]);
  });
  test("the focused terminal's tab (a chat's second terminal) is not a shell", () => {
    const s = { ...strip, terminal: "t1b" };
    expect(foldedTabs(s, tabs, [...panes, { tab: "tab3", terminal: "t1b" }]).map((t) => t.id)).toEqual([]);
  });
  test("none to fold: empty, so no shells pill", () => {
    expect(foldedTabs(strip, [{ id: "tab1" }], panes)).toEqual([]);
  });
});

describe("chatStatus", () => {
  const agents = [{ address: "t1", status: "working" }, { address: "t2", status: "idle" }];
  test("the agent at the chat's terminal, else the chat's own status", () => {
    expect(chatStatus(agents, "t1", null, mostUrgent)).toBe("working");
    expect(chatStatus(agents, "t9", null, mostUrgent, "done")).toBe("done");
    expect(chatStatus(agents, "t1", new Set(["t1"]), mostUrgent)).toBeNull();
  });
});
