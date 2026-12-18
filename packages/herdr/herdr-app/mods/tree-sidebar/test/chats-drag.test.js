import { describe, expect, test } from "bun:test";
import { chatTargets, dropWrite } from "../chats-drag.js";
import { makeDrag } from "../drag.js";
import { build } from "../agent-model/conversations.js";
import { updater } from "../agent-model/conversations-doc.js";
import * as d from "../agent-model/conversations-doc.js";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const iso = (n) => new Date(NOW - n * 3600000).toISOString();
const sess = (id, hours, o = {}) => ({ id, agent: "claude", title: id, directory: "/w/app", timestamp: iso(hours), message_count: 1, resume_command: ["claude", "--resume", id], ...o });
const machine = (o = {}) => ({ name: "mac", online: true, terminals: [anchor], sessions: [], lineage: [], doc: null, repoOf: () => null, ...o });
// Closed chats sit behind "Show more" and a repo card needs a running chat: every list reveals all closed
// chats (ALL), and `machine` carries a running anchor chat in the repo (the assertions leave it out).
const ALL = new Proxy({}, { get: () => 999 });
const list = (machines) => build({ machines, now: NOW, more: ALL });
const anchor = { address: "t-anchor", status: "idle", session: { agent: "claude", id: "anchor" }, folder: "/w/app", program: { agent: true }, title: "", labels: {} };
const maps = (r) => ({
  rows: new Map(r.cards.flatMap((c) => c.rows.filter((x) => x.kind === "chat")).map((x) => [x.id, x])),
  cards: new Map(r.cards.map((c) => [c.id, c])),
});
const rid = (r, key) => [...maps(r).rows.values()].find((x) => x.key === `claude:${key}`).id;
const titles = (r, cardTitle) => r.cards.find((c) => c.title === cardTitle).rows.filter((x) => x.kind === "chat" && !x.running).map((x) => `${"-".repeat(x.depth)}${x.title}`);

// Drops `from` on `hit` through the same drag.js the sidebar uses, then applies the write to the doc and rebuilds.
function drop(mk, doc, from, hit) {
  const r = list([mk(doc)]);
  const w = maps(r);
  const drag = makeDrag({ targets: chatTargets(() => w) });
  drag.press(rid(r, from));
  drag.hover(hit.header ? { kind: "header", id: hit.header } : { kind: "row", id: rid(r, hit.row), x: hit.nest ? 90 : 10, width: 100 });
  const released = drag.release(hit.header ? { kind: "header", id: hit.header } : { kind: "row", id: rid(r, hit.row), x: hit.nest ? 90 : 10, width: 100 });
  if (!released?.target) return { r, doc, refused: true };
  const plan = dropWrite({ ...w, from: rid(r, from), target: released.target });
  if (!plan) return { r, doc, none: true };
  const next = updater(plan.write, NOW)(doc);
  return { r: list([mk(next)]), doc: next, plan };
}
const mk3 = (doc) => machine({ sessions: [sess("a", 1), sess("b", 2), sess("c", 3)], doc });

describe("targets", () => {
  test("scenario: drop on the right third nests, wherever it is drawn after", () => {
    const out = drop(mk3, null, "c", { row: "a", nest: true });
    expect(titles(out.r, "app")).toEqual(["a", "-c", "b"]);
    expect(out.doc.chats["claude:c"].parent).toBe("claude:a");
  });

  test("dropped on the rest of a row, a chat takes its place (reorder)", () => {
    const out = drop(mk3, null, "c", { row: "a", nest: false });
    expect(titles(out.r, "app")).toEqual(["c", "a", "b"]);
    const down = drop(mk3, null, "a", { row: "c", nest: false });
    expect(titles(down.r, "app")).toEqual(["b", "c", "a"]);
  });

  test("a nested chat dropped on a top-level row unnests", () => {
    const doc = { v: 1, chats: { "claude:c": { parent: "claude:a" } } };
    expect(titles(list([mk3(doc)]), "app")).toEqual(["a", "-c", "b"]);
    const out = drop(mk3, doc, "c", { row: "b", nest: false });
    expect(titles(out.r, "app").every((t) => !t.startsWith("-"))).toBe(true);
    expect(out.doc.chats["claude:c"].root).toBe(true);
  });

  test("a drop on a card header moves the chat into that group", () => {
    const doc = { v: 1, groups: [{ id: "g-1", name: "Side quests" }] };
    const r = list([mk3(doc)]);
    const header = r.cards.find((c) => c.title === "Side quests").id;
    const out = drop(mk3, doc, "b", { header });
    expect(titles(out.r, "Side quests")).toEqual(["b"]);
    expect(titles(out.r, "app")).toEqual(["a", "c"]);
  });

  test("a drop on its own card's header changes nothing", () => {
    const r = list([mk3(null)]);
    expect(drop(mk3, null, "a", { header: r.cards[0].id }).none).toBe(true);
  });

  test("a chat nested under a chat dropped on a header becomes a root of that group", () => {
    const doc = { v: 1, groups: [{ id: "g-1", name: "G" }], chats: { "claude:c": { parent: "claude:a" } } };
    const r = list([mk3(doc)]);
    const out = drop(mk3, doc, "c", { header: r.cards.find((c) => c.title === "G").id });
    expect(titles(out.r, "G")).toEqual(["c"]);
  });

  test("scenario: a drop across machines is refused", () => {
    const mk = (doc) => machine({ sessions: [sess("a", 1)], doc });
    const r = list([mk(null), machine({ name: "box", sessions: [sess("x", 1)], doc: null })]);
    const w = maps(r);
    const drag = makeDrag({ targets: chatTargets(() => w) });
    drag.press(rid(r, "a"));
    const other = [...w.rows.values()].find((x) => x.machine === "box");
    drag.hover({ kind: "row", id: other.id, x: 10, width: 100 });
    expect(drag.over).toBeNull();
    const boxCard = r.cards.find((c) => c.machine === "box");
    drag.hover({ kind: "header", id: boxCard.id });
    expect(drag.over).toBeNull();
  });

  test("nothing nests under its own descendant, offline or terminal-keyed rows take no drop", () => {
    const doc = { v: 1, chats: { "claude:b": { parent: "claude:a" }, "claude:c": { parent: "claude:b" } } };
    const r = list([mk3(doc)]);
    const w = maps(r);
    const t = chatTargets(() => w);
    expect(t(rid(r, "a"), { kind: "row", id: rid(r, "c"), zone: "nest" })).toBeNull();
    expect(t(rid(r, "a"), { kind: "row", id: rid(r, "c"), zone: "place" })).toMatchObject({ nest: false });
    const sessionless = list([machine({ sessions: [sess("a", 1)], terminals: [{ address: "t9", status: "idle", folder: "/w/app", program: { agent: true }, labels: {} }] })]);
    const sw = maps(sessionless);
    const loose = [...sw.rows.values()].find((x) => !x.organisable);
    expect(chatTargets(() => sw)(rid(sessionless, "a"), { kind: "row", id: loose.id, zone: "place" })).toBeNull();
    expect(chatTargets(() => sw)(loose.id, { kind: "row", id: rid(sessionless, "a"), zone: "place" })).toBeNull();
    const off = list([machine({ online: false, sessions: [sess("a", 1), sess("b", 2)] })]);
    const ow = maps(off);
    expect(chatTargets(() => ow)(rid(off, "a"), { kind: "row", id: rid(off, "b"), zone: "place" })).toBeNull();
  });
});
