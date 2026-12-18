// Show less, a card's search button, New chat from the header and a card, and the Chats-mode keys.
import { beforeEach, describe, expect, test } from "bun:test";
import { host, byId, idsOf, texts, makeCx } from "./fake-host.js";
import { buildTree } from "../tree.js";
import { parseCommand, planCommand } from "../commands.js";
import { newChatProps, cardSearchProps } from "../chats-model.js";
import { agent, space } from "./tree-fixtures.js";

const { chatCard } = await import("../render/chat-card.js");
const { chatMethods } = await import("../chats-view.js");

const cfg = { colors: {}, text_sizes: { fold: 11, space: 12, agent: 12, agent_index: 10, check: 10 }, space_weight: 600, glyph_font: "x" };
const t = new Proxy({}, { get: () => "#808080" });
const row = (id, over = {}) => ({ kind: "chat", id, machine: "this computer", title: id, running: false, depth: 0, folder: "/w/drift", repo: { key: "/w/drift", name: "drift" }, ...over });
const card = (rows, over = {}) => ({
  id: "this computer\0repo:/w/drift", machine: "this computer", kind: "repo", group: "repo:/w/drift", title: "drift", sub: "/w/drift", rows,
  scope: { repos: ["/w/drift"], names: ["drift"] }, folded: false, minimized: false, offline: false,
  counts: { running: 0, closed: 3, total: 3, status: [] }, ...over,
});
const ctx = (over = {}) => {
  const calls = [];
  const header = { toggle() {}, add: (cx) => calls.push(["add"]), search: (cx) => calls.push(["search"]) };
  return {
    calls, now: Date.now(), focusedTerminal: null, markOf: () => null, fadedOf: () => false, litHeader: () => false,
    headerOf: () => ({ ...header, ...over.header }), row: () => ({}), more: (r) => calls.push(["more", r.hidden]), less: (r) => calls.push(["less", r.cardId]), peek: null,
  };
};
const less = { kind: "less", id: "c\0less", machine: "this computer", cardId: "this computer\0repo:/w/drift", shown: 2 };
const more = { kind: "more", id: "c\0more", machine: "this computer", cardId: "this computer\0repo:/w/drift", hidden: 4 };

describe("Show less row", () => {
  test("drawn like Show N more, and clicking it calls less(row)", () => {
    const c = ctx();
    const tree = chatCard(t, cfg, card([row("a", { running: true }), row("b"), more, less]), c);
    const lessEl = idsOf(tree, "chat-less-");
    const moreEl = idsOf(tree, "chat-more-");
    expect(lessEl.length).toBe(1);
    expect(moreEl.length).toBe(1);
    expect(texts(byId(tree, lessEl[0]))).toEqual(["Show less"]);
    expect(texts(byId(tree, moreEl[0]))).toEqual(["Show 4 more"]);
    let stopped = false;
    byId(tree, lessEl[0]).$on.on_click({}, { stop_propagation: () => (stopped = true) });
    expect(c.calls).toEqual([["less", less.cardId]]);
    expect(stopped).toBe(true);
  });
  test("no less row in the model, none drawn", () => {
    const tree = chatCard(t, cfg, card([row("a", { running: true })]), ctx());
    expect(idsOf(tree, "chat-less-")).toEqual([]);
  });
  test("showLessChats resets that card's revealed count and leaves others", () => {
    const self = { chatsMore: { x: 20, [less.cardId]: 30 } };
    const cx = makeCx();
    chatMethods.showLessChats.call(self, less, cx);
    expect(self.chatsMore).toEqual({ x: 20, [less.cardId]: 0 });
    expect(cx.notified).toBe(1);
  });
});

describe("card search button", () => {
  test("a card with a scope has one; clicking it runs search", () => {
    const c = ctx();
    const tree = chatCard(t, cfg, card([row("a")]), c);
    const id = idsOf(tree, "chat-card-search-");
    expect(id.length).toBe(1);
    byId(tree, id[0]).$on.on_click({}, { stop_propagation() {} });
    expect(c.calls).toEqual([["search"]]);
  });
  test("a card without a scope (Pinned, Archived) has none", () => {
    const tree = chatCard(t, cfg, card([row("a")], { scope: null }), ctx({ header: { search: null } }));
    expect(idsOf(tree, "chat-card-search-")).toEqual([]);
  });
  test("headerOf wires search only for cards with a scope", () => {
    const self = { chatDrag: {} };
    expect(typeof chatMethods.headerOf.call(self, card([])).search).toBe("function");
    expect(chatMethods.headerOf.call(self, card([], { kind: "pinned", scope: null })).search).toBeNull();
  });
  test("the button opens resume with the scope and the card's machine", () => {
    host.overlays = [];
    const c = card([row("a")], { scope: { repos: ["/w/a", "/w/b"], names: ["a", "b"] }, kind: "group" });
    chatMethods.searchCard.call({ closeCards() {} }, c, makeCx());
    expect(host.overlays).toEqual([{ mod: "resume", kind: "dialog", width: 0.9, height: 0.85, props: { scope: c.scope, machine: "" } }]);
    host.overlays = [];
    chatMethods.searchCard.call({ closeCards() {} }, { ...c, machine: "vps" }, makeCx());
    expect(host.overlays[0].props.machine).toBe("vps");
  });
  test("cardSearchProps", () => {
    expect(cardSearchProps({ scope: { repos: ["/r"], names: ["r"] }, machine: "this computer" })).toEqual({ scope: { repos: ["/r"], names: ["r"] }, machine: "" });
  });
});

describe("New chat opens the dialog in chat mode", () => {
  beforeEach(() => { host.overlays = []; host.notes = []; host.shared = {}; });
  const self = { closeCards() {} };
  test("the header's +: the focused chat's folder and machine", () => {
    host.shared["tree-sidebar.chat-focus"] = { machine: "vps", folder: "/w/drift/.ez/x", repo: "/w/drift" };
    chatMethods.newChatFocused.call(self, makeCx());
    expect(host.overlays).toEqual([{ mod: "new-space", kind: "dialog", width: 760, height: 600, props: { mode: "chat", folder: "/w/drift/.ez/x", machine: "vps" } }]);
  });
  test("the header's + on this computer says machine ''", () => {
    host.shared["tree-sidebar.chat-focus"] = { machine: "this computer", folder: "/w/drift", repo: "/w/drift" };
    chatMethods.newChatFocused.call(self, makeCx());
    expect(host.overlays[0].props).toEqual({ mode: "chat", folder: "/w/drift", machine: "" });
  });
  test("nothing focused: the dialog's own defaults", () => {
    chatMethods.newChatFocused.call(self, makeCx());
    expect(host.overlays[0].props).toEqual({ mode: "chat" });
  });
  test("a repo card's +: its repo folder", () => {
    chatMethods.newChatIn.call(self, card([row("a", { folder: "/w/drift/.ez/x" })]), makeCx());
    expect(host.overlays[0].props).toEqual({ mode: "chat", folder: "/w/drift", machine: "" });
  });
  test("a user group's +: its newest chat's folder", () => {
    chatMethods.newChatIn.call(self, card([row("a", { folder: "/w/api" }), row("b", { folder: "/w/web" })], { kind: "group", sub: null, machine: "vps" }), makeCx());
    expect(host.overlays[0].props).toEqual({ mode: "chat", folder: "/w/api", machine: "vps" });
  });
  test("a group without a folder warns instead", () => {
    chatMethods.newChatIn.call(self, card([], { kind: "group", sub: null }), makeCx());
    expect(host.overlays).toEqual([]);
    expect(host.notes.length).toBe(1);
  });
  test("newChatProps", () => {
    expect(newChatProps({ folder: "/f", machine: "this computer" })).toEqual({ mode: "chat", folder: "/f", machine: "" });
    expect(newChatProps()).toEqual({ mode: "chat" });
  });
});

describe("Chats-mode next/previous keys", () => {
  const chats = (focused, ids = ["c1", "c2", "c3"]) => ({ order: ids.map((id) => ({ id: `m\0${id}`, terminal: id })), focused });
  const spaces = { tree: buildTree({ spaces: [space("s1", { active: true }), space("s2")], agents: [agent("a", "s1", 1), agent("b", "s2", 1, { focused: true })] }), skip: new Set() };
  const run = (cmd, model) => planCommand(parseCommand(cmd), { ...spaces, ...model });
  const go = (id) => [{ run: ["agent.focus", { terminal: id }] }, { reveal: `chat:m\0${id}` }];

  test("step forward and back", () => {
    for (const k of ["next-agent", "next-entry"]) expect(run(k, { chats: chats("c2") })).toEqual(go("c3"));
    for (const k of ["prev-agent", "prev-entry"]) expect(run(k, { chats: chats("c2") })).toEqual(go("c1"));
  });
  test("wraps at both ends", () => {
    expect(run("next-agent", { chats: chats("c3") })).toEqual(go("c1"));
    expect(run("prev-agent", { chats: chats("c1") })).toEqual(go("c3"));
  });
  test("nothing focused: next is the first, previous the last", () => {
    expect(run("next-agent", { chats: chats(null) })).toEqual(go("c1"));
    expect(run("prev-entry", { chats: chats(null) })).toEqual(go("c3"));
    expect(run("next-agent", { chats: chats("not-a-chat") })).toEqual(go("c1"));
  });
  test("no running chats: nothing", () => {
    expect(run("next-agent", { chats: { order: [], focused: null } })).toEqual([]);
  });
  test("Spaces mode (no chats model) is unchanged", () => {
    expect(run("next-agent")).toEqual(planCommand(parseCommand("next-agent"), spaces));
    expect(run("next-agent")[0]).toEqual({ run: ["agent.focus", { terminal: "a" }] });
    expect(run("next-entry", { chats: null })).toEqual(planCommand(parseCommand("next-entry"), spaces));
  });
  test("other commands in Chats mode are not stepped", () => {
    expect(run("agent-1", { chats: chats("c1") })).toEqual(planCommand(parseCommand("agent-1"), spaces));
  });
  test("chatStepModel: running online chats in list order, focused terminal", () => {
    host.focused = { terminal: "t2" };
    const cards = [{ rows: [{ kind: "chat", id: "1", running: true, terminal: "t1" }, { kind: "chat", id: "2", running: false, terminal: null }, { kind: "more" }] }, { rows: [{ kind: "chat", id: "3", running: true, terminal: "t2" }, { kind: "chat", id: "4", running: true, offline: true, terminal: "t9" }] }];
    const m = chatMethods.chatStepModel.call({ chatBuilt: { cards } });
    expect(m.order.map((r) => r.terminal)).toEqual(["t1", "t2"]);
    expect(m.focused).toBe("t2");
  });
});
