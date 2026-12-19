import { test, expect, describe } from "bun:test";
import { pillPlan, foldedTabs, chatStatus, shellShown, SHELLS } from "../strip.js";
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

describe("pillPlan with a shell focused", () => {
  test("the last strip stays, the shells pill selected", () => {
    const p = pillPlan({ mode: "chats", strip: null, last: strip, focusedTerminal: "sh1", tabs, panes });
    expect(p.chats.map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(p.selected).toBe(SHELLS);
    expect(p.shells.map((t) => t.id)).toEqual(["tab3"]);
    expect(p.strip).toBe(strip);
  });
  test("a terminal in a chat's tab, or none of the last strip's chats in this space: the space's tabs", () => {
    expect(pillPlan({ mode: "chats", strip: null, last: strip, focusedTerminal: "sh2", tabs, panes })).toBeNull();
    const elsewhere = [{ tab: "x1", terminal: "sh9" }];
    expect(pillPlan({ mode: "chats", strip: null, last: strip, focusedTerminal: "sh9", tabs: [{ id: "x1" }], panes: elsewhere })).toBeNull();
    expect(pillPlan({ mode: "spaces", strip: null, last: strip, focusedTerminal: "sh1", tabs, panes })).toBeNull();
  });
  test("a live strip wins over the last one", () => {
    const p = pillPlan({ mode: "chats", strip, last: { ...strip, chats: [chats[0]] }, focusedTerminal: "t2", tabs, panes });
    expect(p.selected).toBe("b");
    expect(p.strip).toBe(strip);
  });
});

describe("shellShown", () => {
  const shells = [{ id: "s1" }, { id: "s2" }, { id: "s3" }];
  test("the active shell, else the remembered one, else the first", () => {
    expect(shellShown([{ id: "s1" }, { id: "s2", active: true }], "s1").id).toBe("s2");
    expect(shellShown(shells, "s3").id).toBe("s3");
    expect(shellShown(shells, "gone").id).toBe("s1");
    expect(shellShown([], "s1")).toBeNull();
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
