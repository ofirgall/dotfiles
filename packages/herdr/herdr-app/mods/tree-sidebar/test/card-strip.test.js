// The card strip tree-sidebar publishes for tab-status.
import { describe, expect, test } from "bun:test";
import { host, makeCx } from "./fake-host.js";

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
