import { describe, expect, test } from "bun:test";
import { LOCAL, onOf, nameOf, terminalsOf, kindTag, foldedText, rowLook, agentOrder, terminalFor, hoverFacts, actionsOf, needsConfirm, cardActions, numberLabel } from "../chats-model.js";
import { build } from "../agent-model/conversations.js";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const iso = (d) => new Date(NOW - d * 86400000).toISOString();
const sess = (id, o = {}) => ({ id, agent: "claude", title: `chat ${id}`, directory: "/w/app", timestamp: iso(1), message_count: 5, resume_command: ["claude", "--resume", id], ...o });
const term = (address, id, o = {}) => ({ address, status: "idle", session: { agent: "claude", id }, program: { agent: true }, labels: {}, ...o });
// Closed chats sit behind "Show more" and a repo card needs a running chat: `mkClosed` reveals them all and adds a
// running anchor chat in the repo (always row 0; the closed ones follow).
const ALL = new Proxy({}, { get: () => 999 });
const mk = (o) => build({ machines: [{ name: LOCAL, online: true, terminals: [], sessions: [], lineage: [], doc: null, repoOf: () => null, ...o }], now: NOW });
const mkClosed = ({ terminals = [], ...o }) => build({ machines: [{ name: LOCAL, online: true, terminals: [term("t-anchor", "anchor", { folder: "/w/app" }), ...terminals], sessions: [], lineage: [], doc: null, repoOf: () => null, ...o }], now: NOW, more: ALL });

describe("machine names", () => {
  test("this computer is null to the app", () => {
    expect(onOf(LOCAL)).toBeNull();
    expect(onOf("box")).toBe("box");
    expect(nameOf(null)).toBe(LOCAL);
    expect(nameOf("box")).toBe("box");
  });
  test("terminals split by address prefix", () => {
    const all = [{ address: "t1" }, { address: "box/t2" }, { address: "boxer/t3" }];
    expect(terminalsOf(all, LOCAL)).toEqual([{ address: "t1" }]);
    expect(terminalsOf(all, "box")).toEqual([{ address: "box/t2" }]);
  });
});

describe("cards", () => {
  test("scenario: folded card reads 2 running · 3 closed", () => {
    const r = mk({
      terminals: [term("t1", "a"), term("t2", "b")],
      sessions: [sess("a"), sess("b"), sess("c"), sess("d"), sess("e")],
      doc: { v: 1, groups: [{ id: "repo:/w/app", name: "app", minimized: true }] },
    });
    const c = r.cards.find((x) => x.title === "app");
    expect(c.folded).toBe(true);
    expect(foldedText(c)).toBe("2 running · 3 closed");
    expect(kindTag(c)).toBe("repo");
  });
  test("tags", () => {
    expect(kindTag({ kind: "pinned" })).toBe("pins");
    expect(kindTag({ kind: "group" })).toBe("mine");
    expect(kindTag({ kind: "archived" })).toBe("fr");
    expect(kindTag({ kind: "repo", offline: true })).toBe("offline");
    expect(foldedText({ kind: "archived", counts: { running: 0, closed: 3, total: 3 } })).toBe("3 archived");
    expect(foldedText({ kind: "repo", counts: { running: 0, closed: 0, total: 0 } })).toBe("empty");
  });
});

describe("rows", () => {
  test("scenario: a closed chat has a hollow mark and no number", () => {
    const r = mkClosed({ sessions: [sess("a")] });
    expect(r.cards[0].rows[1].key).toBe("claude:a");
    expect(rowLook(r.cards[0].rows[1])).toMatchObject({ mark: "hollow", number: "", dim: true });
  });
  test("a running chat is filled with its number; the tenth is 0; an offline one is grey and unnumbered", () => {
    const r = mk({ terminals: [term("t1", "a", { status: "working" })], sessions: [sess("a")] });
    expect(rowLook(r.cards[0].rows[0])).toMatchObject({ mark: "filled", number: "1", status: "working", dim: false });
    expect(numberLabel(10)).toBe("0");
    const off = build({ machines: [{ name: "box", online: false, terminals: [term("box/t1", "a")], sessions: [sess("a")], doc: null }], now: NOW });
    expect(rowLook(off.cards[0].rows[0])).toMatchObject({ grey: true, number: "", dim: true });
  });
  test("ctrl+N order follows the index", () => {
    const r = mk({ terminals: [term("t1", "a"), term("t2", "b")], sessions: [sess("a"), sess("b", { timestamp: iso(0.5) })] });
    const order = agentOrder(r.index);
    expect(order).toHaveLength(2);
    expect(terminalFor(r.index, 1)).toBe(order[0]);
    expect(terminalFor(r.index, 3)).toBeNull();
  });
});

describe("hover card and actions", () => {
  test("scenario: the space is only in the card", () => {
    const r = mk({ terminals: [term("t1", "a")], sessions: [sess("a")] });
    const f = hoverFacts(r.cards[0].rows[0], { places: { spaceName: "herdr-app", tabName: "fix" }, branch: "main" });
    expect(f).toMatchObject({ place: "herdr-app · fix", branch: "main", folder: "/w/app", machine: LOCAL, messages: 5, number: "1" });
  });
  test("a closed chat says not running", () => {
    const f = hoverFacts(mkClosed({ sessions: [sess("a")] }).cards[0].rows[1]);
    expect(f).toMatchObject({ place: "not running", number: null, status: null });
  });
  test("actions", () => {
    const rows = mkClosed({ terminals: [term("t1", "a", { status: "working", folder: "/w/app" })], sessions: [sess("a"), sess("b")] }).cards[0].rows.filter((r) => r.key !== "claude:anchor");
    expect(actionsOf(rows[0]).map((a) => a.id)).toEqual(["open", "pin", "rename", "move", "archive"]);
    expect(actionsOf(rows[1]).map((a) => a.id)).toEqual(["resume", "pin", "rename", "move", "archive"]);
    expect(needsConfirm(rows[0])).toBe(true);
    expect(needsConfirm(rows[1])).toBe(false);
    expect(needsConfirm({ running: true, status: "idle" })).toBe(false);
    expect(actionsOf({ organisable: false, running: true })).toEqual([{ id: "open", label: "Open" }]);
    expect(actionsOf({ offline: true, organisable: true })).toEqual([]);
    expect(actionsOf({ organisable: true, running: false, pinned: 5, archived: 7 }).map((a) => a.id)).toEqual(["resume", "unpin", "rename", "move", "unarchive"]);
  });
  test("card menu", () => {
    expect(cardActions({ kind: "group", minimized: false }).map((a) => a.id)).toEqual(["new-group", "rename", "minimize", "move-up", "move-down", "delete"]);
    expect(cardActions({ kind: "repo", minimized: true }).map((a) => a.id)).toContain("restore");
    expect(cardActions({ kind: "pinned" }).map((a) => a.id)).toEqual(["new-group"]);
  });
});
