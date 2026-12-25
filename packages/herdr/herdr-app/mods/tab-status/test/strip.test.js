import { test, expect, describe } from "bun:test";
import { pillPlan, shellsOf, chatStatus, withLeaving } from "../strip.js";
import { mostUrgent } from "../glyphs.js";

// Space A: chats a (tab1) and b (tab2), shell tab3, and tab4 mixing a shell with chat c. Space B: chat d (tab5), shell tab6.
const chats = [{ id: "a", terminal: "t1" }, { id: "b", terminal: "t2" }, { id: "c", terminal: "t3" }, { id: "d", terminal: "t4" }];
const strip = { card: { id: "c1" }, chats, terminal: "t2", focus: "b" };
const spaces = [
  { id: "A", tabs: [{ id: "tab1" }, { id: "tab2" }, { id: "tab3" }, { id: "tab4" }] },
  { id: "B", tabs: [{ id: "tab5" }, { id: "tab6" }] },
];
const panes = [
  { tab: "tab1", terminal: "t1" }, { tab: "tab2", terminal: "t2" }, { tab: "tab3", terminal: "sh1" },
  { tab: "tab4", terminal: "sh2" }, { tab: "tab4", terminal: "t3" }, { tab: "tab5", terminal: "t4" }, { tab: "tab6", terminal: "sh3" },
];
const ids = (m, k) => m.get(k).map((t) => t.id);

describe("shellsOf", () => {
  test("each chat gets its own space's tabs that run no chat; a mixed tab is not a shell", () => {
    const m = shellsOf(strip, spaces, panes);
    expect(ids(m, "a")).toEqual(["tab3"]);
    expect(ids(m, "b")).toEqual(["tab3"]);
    expect(ids(m, "d")).toEqual(["tab6"]);
  });
  test("a chat with no pane found: none", () => {
    expect(shellsOf({ ...strip, chats: [{ id: "z", terminal: "nope" }] }, spaces, panes).get("z")).toEqual([]);
  });
});

describe("pillPlan", () => {
  test("a chats strip for the focused terminal: one pill per chat, the focused one selected, no shell", () => {
    const p = pillPlan({ mode: "chats", strip, focusedTerminal: "t2", spaces, panes });
    expect(p.chats.map((c) => c.id)).toEqual(["a", "b", "c", "d"]);
    expect(p.selected).toBe("b");
    expect(p.shell).toBeNull();
    expect(ids(p.shells, "d")).toEqual(["tab6"]);
  });
  test("Spaces mode, no strip, empty strip, a stale strip: the space's tabs", () => {
    expect(pillPlan({ mode: "spaces", strip, focusedTerminal: "t2", spaces, panes })).toBeNull();
    expect(pillPlan({ mode: "chats", strip: null, focusedTerminal: "t2", spaces, panes })).toBeNull();
    expect(pillPlan({ mode: "chats", strip: { ...strip, chats: [] }, focusedTerminal: "t2", spaces, panes })).toBeNull();
    expect(pillPlan({ mode: "chats", strip, focusedTerminal: "sh1", spaces, panes })).toBeNull();
    expect(pillPlan({ mode: "chats", strip, focusedTerminal: null, spaces, panes })).toBeNull();
    expect(pillPlan({ mode: "chats", strip: { ...strip, focus: "zz" }, focusedTerminal: "t2", spaces, panes })).toBeNull();
  });
  test("a shell focused: the last strip stays, the first chat of that shell's space selected", () => {
    const p = pillPlan({ mode: "chats", strip: null, last: strip, focusedTerminal: "sh3", spaces, panes });
    expect(p.selected).toBe("d");
    expect(p.shell).toBe("tab6");
    expect(pillPlan({ mode: "chats", strip: null, last: strip, focusedTerminal: "sh1", spaces, panes }).selected).toBe("a");
  });
  test("a shell no chat of the last strip shares a space with, or a mixed tab: the space's tabs", () => {
    const more = [...panes, { tab: "x1", terminal: "sh9" }];
    expect(pillPlan({ mode: "chats", strip: null, last: strip, focusedTerminal: "sh9", spaces: [...spaces, { id: "C", tabs: [{ id: "x1" }] }], panes: more })).toBeNull();
    expect(pillPlan({ mode: "chats", strip: null, last: strip, focusedTerminal: "sh2", spaces, panes })).toBeNull();
  });
});

describe("pillPlan with the sidebar hidden (the strip stays as last drawn)", () => {
  const running = ["t1", "t2", "t3", "t4", "sh1", "sh2", "sh3"];
  const plan = (over) => pillPlan({ mode: "chats", strip, last: strip, spaces, panes, running, ...over });
  test("two jumps in a row: the pills stay, the focused chat selected", () => {
    const first = plan({ focusedTerminal: "t3" });
    expect(first.chats.map((c) => c.id)).toEqual(["a", "b", "c", "d"]);
    expect(first.selected).toBe("c");
    expect(first.shell).toBeNull();
    const second = plan({ focusedTerminal: "t4", last: first.strip });
    expect(second.selected).toBe("d");
    expect(ids(second.shells, "d")).toEqual(["tab6"]);
  });
  test("no strip published, or one without the chat: the last drawn one", () => {
    expect(plan({ strip: null, focusedTerminal: "t1" }).selected).toBe("a");
    const other = { card: { id: "c2" }, chats: [{ id: "x", terminal: "t9" }], terminal: "t9", focus: "x" };
    expect(plan({ strip: other, focusedTerminal: "t1" }).strip).toBe(strip);
    expect(pillPlan({ mode: "chats", strip, last: null, focusedTerminal: "t1", spaces, panes }).selected).toBe("a");
  });
  test("an ended chat is dropped; the remembered strip stays whole", () => {
    const p = plan({ focusedTerminal: "t2", strip: { ...strip, terminal: "t1", focus: "a" }, running: ["t2", "t3", "t4"] });
    expect(p.chats.map((c) => c.id)).toEqual(["b", "c", "d"]);
    expect([...p.shells.keys()]).toEqual(["b", "c", "d"]);
    expect(p.strip.chats).toHaveLength(4);
  });
  test("focus on another card: the space's tabs", () => {
    const more = [...panes, { tab: "x1", terminal: "t9" }];
    expect(plan({ focusedTerminal: "t9", panes: more, spaces: [...spaces, { id: "C", tabs: [{ id: "x1" }] }], running: [...running, "t9"] })).toBeNull();
  });
  test("a focused shell: an ended chat is dropped there too", () => {
    const p = plan({ strip: null, focusedTerminal: "sh1", running: ["t2", "t3", "t4", "sh1"] });
    expect(p.chats.map((c) => c.id)).toEqual(["b", "c", "d"]);
    expect(p.selected).toBe("b");
    expect(p.shell).toBe("tab3");
    // Its space's chats all ended: nothing owns the shell.
    expect(plan({ strip: null, focusedTerminal: "sh1", running: ["t4", "sh1"] })).toBeNull();
  });
  test("a chat that ends while another keeps focus is dropped", () => {
    const p = plan({ focusedTerminal: "t2", running: ["t2", "t3", "t4"] });
    expect(p.chats.map((c) => c.id)).toEqual(["b", "c", "d"]);
    expect(p.selected).toBe("b");
  });
  test("a chat focused on its second terminal stays, its first one ended", () => {
    const p = plan({ strip: { ...strip, terminal: "t9", focus: "b" }, focusedTerminal: "t9", running: ["t1", "t9"] });
    expect(p.chats.map((c) => c.id)).toEqual(["a", "b"]);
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

describe("withLeaving", () => {
  const entries = [{ key: "a", chat: {} }, { key: "shell:x", tab: {}, owner: "a" }, { key: "b", chat: {} }];
  test("a closing shell goes back after its chat's block, marked leaving", () => {
    const out = withLeaving(entries, [{ key: "shell:y", owner: "a", n: 3 }]);
    expect(out.map((e) => e.key)).toEqual(["a", "shell:x", "shell:y", "b"]);
    expect(out[2].leaving).toBe(true);
    expect(withLeaving(entries, [{ key: "shell:z", owner: "b" }]).map((e) => e.key)).toEqual(["a", "shell:x", "b", "shell:z"]);
  });
  test("its chat gone: dropped", () => {
    expect(withLeaving(entries, [{ key: "shell:z", owner: "gone" }]).map((e) => e.key)).toEqual(["a", "shell:x", "b"]);
  });
});
