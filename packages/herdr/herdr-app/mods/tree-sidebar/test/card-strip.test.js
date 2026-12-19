// The card strip tree-sidebar publishes for tab-status, and the card-aware tab keys.
import { describe, expect, test } from "bun:test";
import { host, makeCx } from "./fake-host.js";
import { parseCommand, planCommand } from "../commands.js";

const { chatMethods } = await import("../chats-view.js");
const { stripFor } = await import("../chats-model.js");

const row = (id, n, over = {}) => ({ kind: "chat", id, key: id, number: n, title: `chat ${id}`, status: "idle", terminal: `t${n}`, running: true, offline: false, folder: "/w/drift", repo: { key: "/w/drift", name: "drift" }, ...over });
const card = (rows, over = {}) => ({ id: "c1", title: "drift", kind: "repo", machine: "this computer", rows, ...over });
const cards = [card([row("a", 1), row("b", 2), row("c", 3, { folder: "/w/drift.wt" })]), card([row("x", 4)], { id: "c2", title: "other" })];

describe("stripFor", () => {
  test("follows focus: the card of the focused terminal, with the focused chat", () => {
    const s = stripFor(cards, "t2");
    expect(s.card.id).toBe("c1");
    expect(s.chats.map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(s.chats[2].worktree).toBe(true);
    expect(s.terminal).toBe("t2");
    expect(s.focus).toBe("b");
    expect(stripFor(cards, "t4").card.id).toBe("c2");
  });
  test("a chat on two terminals is found by either", () => {
    const two = [card([row("a", 1, { terminals: ["t1", "t9"] }), row("b", 2)])];
    expect(stripFor(two, "t9").focus).toBe("a");
  });
  test("a shell terminal gives null", () => { expect(stripFor(cards, "shell")).toBeNull(); expect(stripFor(cards, null)).toBeNull(); });
});

describe("publishCardStrip", () => {
  test("writes only when the JSON changes", () => {
    const self = { publishCardStrip: chatMethods.publishCardStrip };
    host.shared = {};
    const s1 = stripFor(cards, "t1");
    self.publishCardStrip(s1);
    expect(host.shared["tree-sidebar.card-strip"].focus).toBe("a");
    host.shared["tree-sidebar.card-strip"] = "sentinel";
    self.publishCardStrip(stripFor(cards, "t1")); // same JSON: not written
    expect(host.shared["tree-sidebar.card-strip"]).toBe("sentinel");
    self.publishCardStrip(stripFor(cards, "t2")); // focus moved
    expect(host.shared["tree-sidebar.card-strip"].focus).toBe("b");
    self.publishCardStrip(null); // Spaces mode
    expect(host.shared["tree-sidebar.card-strip"]).toBeNull();
    host.shared["tree-sidebar.card-strip"] = "sentinel";
    self.publishCardStrip(null);
    expect(host.shared["tree-sidebar.card-strip"]).toBe("sentinel");
  });
});

describe("next-tab / prev-tab", () => {
  const strip = stripFor(cards, "t3");
  const chats = (focused) => ({ order: [], focused });
  const plan = (type, over) => planCommand({ type }, { tree: [], skip: new Set(), chats: chats("t3"), strip, ...over });
  test("parse", () => {
    expect(parseCommand("next-tab")).toEqual({ type: "next-tab" });
    expect(parseCommand("prev-tab")).toEqual({ type: "prev-tab" });
  });
  test("steps the card's chats, wrapping", () => {
    expect(plan("next-tab")[0]).toEqual({ run: ["agent.focus", { terminal: "t1" }] }); // 3 -> 1
    expect(plan("prev-tab")[0]).toEqual({ run: ["agent.focus", { terminal: "t2" }] });
    const s2 = stripFor(cards, "t1");
    expect(plan("prev-tab", { strip: s2, chats: chats("t1") })[0]).toEqual({ run: ["agent.focus", { terminal: "t3" }] }); // wrap back
    expect(plan("next-tab", { strip: s2, chats: chats("t1") })[0]).toEqual({ run: ["agent.focus", { terminal: "t2" }] });
  });
  test("a chat's second terminal still steps from its chat", () => {
    const two = [card([row("a", 1, { terminals: ["t1", "t9"] }), row("b", 2)])];
    expect(plan("next-tab", { strip: stripFor(two, "t9"), chats: chats("t9") })[0]).toEqual({ run: ["agent.focus", { terminal: "t2" }] });
  });
  test("a shell terminal (no strip) runs tab.next / tab.prev", () => {
    expect(plan("next-tab", { strip: null, chats: chats("shell") })).toEqual([{ run: ["tab.next"] }]);
    expect(plan("prev-tab", { strip: null, chats: chats("shell") })).toEqual([{ run: ["tab.prev"] }]);
  });
  test("a stale strip (focus moved to another terminal) falls back", () => {
    expect(plan("next-tab", { chats: chats("shell") })).toEqual([{ run: ["tab.next"] }]);
  });
  test("Spaces mode (no chats model) runs tab.next / tab.prev", () => {
    expect(plan("next-tab", { chats: null })).toEqual([{ run: ["tab.next"] }]);
    expect(plan("prev-tab", { chats: null, strip: null })).toEqual([{ run: ["tab.prev"] }]);
  });
});

describe("pills (tab-status.pills): tab-N and the tab keys", () => {
  const pills = { items: [{ terminal: "t1", id: "r1" }, { terminal: "t2", id: "r2" }, { tab: "sh" }], selected: 1 };
  const plan = (cmd, over) => planCommand(cmd, { tree: [], skip: new Set(), chats: { order: [], focused: "t2" }, pills, ...over });
  test("parse tab-1..9", () => {
    expect(parseCommand("tab-3")).toEqual({ type: "tab", n: 3 });
    expect(parseCommand("tab-0")).toBeNull();
  });
  test("tab-N picks the Nth pill: a chat or the shell", () => {
    expect(plan({ type: "tab", n: 1 })).toEqual([{ run: ["agent.focus", { terminal: "t1" }] }, { reveal: "chat:r1" }]);
    expect(plan({ type: "tab", n: 3 })).toEqual([{ run: ["tab.select", { id: "sh" }] }]);
    expect(plan({ type: "tab", n: 7 })).toEqual([]);
  });
  test("no pills (or Spaces mode): the space's Nth tab", () => {
    expect(plan({ type: "tab", n: 2 }, { pills: null })).toEqual([{ run: ["tab.select", { index: 2 }] }]);
    expect(plan({ type: "tab", n: 2 }, { chats: null })).toEqual([{ run: ["tab.select", { index: 2 }] }]);
  });
  test("the tab keys step the pills, the shell included, wrapping", () => {
    expect(plan({ type: "next-tab" })[0]).toEqual({ run: ["tab.select", { id: "sh" }] });
    expect(plan({ type: "next-tab" }, { pills: { ...pills, selected: 2 } })[0]).toEqual({ run: ["agent.focus", { terminal: "t1" }] });
    expect(plan({ type: "prev-tab" }, { pills: { ...pills, selected: 0 } })[0]).toEqual({ run: ["tab.select", { id: "sh" }] });
  });
});
