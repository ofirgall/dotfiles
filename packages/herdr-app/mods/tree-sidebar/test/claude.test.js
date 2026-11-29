import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DONE_LINGER_MS, grepArgs, metaId, parentsFromGrep, parseMeta, parseStat, prune, pruneDone,
  reconcile, reconcileHistory, recordTimes, statCommand, subagentDir,
} from "../claude.js";

const fx = (n) => readFileSync(new URL(`./fixtures/claude/${n}`, import.meta.url), "utf8");
const RUNNING = fx("meta-running.json");
const FINISHED = fx("meta-finished.json");

const rec = (id, finished = false, over = {}) => ({
  id, kind: "general-purpose", description: `desc ${id}`, toolUseId: null, spawnDepth: 1,
  background: false, finished, createdAt: null, startedAt: null, endedAt: null, ...over,
});
const sub = (id, state, over = {}) => ({
  id, kind: "general-purpose", description: `desc ${id}`, parent: null, background: false,
  state, doneAt: null, startedAt: null, endedAt: null, ...over,
});
const run = (o) => reconcile({ previous: [], records: [], parentLive: true, sessionObservedAt: null, parents: new Map(), now: 0, ...o });
const ids = (l) => l.map((s) => s.id);

describe("meta parsing", () => {
  test("subagentDir layout", () => {
    expect(subagentDir("/p/proj/abc-123.jsonl")).toBe("/p/proj/abc-123/subagents");
    expect(subagentDir("/p/proj/abc-123.txt")).toBeNull();
    expect(subagentDir("/")).toBeNull();
  });
  test("metaId", () => {
    expect(metaId("agent-aaa.meta.json")).toBe("aaa");
    expect(metaId("agent-.meta.json")).toBeNull();
    expect(metaId("agent-aaa.jsonl")).toBeNull();
    expect(metaId("notes.txt")).toBeNull();
  });
  test("running and finished", () => {
    const a = parseMeta("aaa", RUNNING, { createdAt: 5 });
    expect(a).toMatchObject({ id: "aaa", kind: "general-purpose", description: "Wave 2a: schemas",
      toolUseId: "toolu_019fx", spawnDepth: 1, background: true, finished: false, createdAt: 5 });
    const b = parseMeta("bbb", FINISHED);
    expect(b).toMatchObject({ spawnDepth: 2, background: false, finished: true });
  });
  test("finished false is running", () => {
    expect(parseMeta("x", '{"agentType":"t","finished":false}').finished).toBe(false);
  });
  test("minimal meta uses defaults", () => {
    const r = parseMeta("x", "{}");
    expect(r.kind).toBe("");
    expect(r.toolUseId).toBeNull();
    expect(r.spawnDepth).toBe(1);
  });
  test("malformed and truncated are skipped", () => {
    expect(parseMeta("a", "not json")).toBeNull();
    expect(parseMeta("a", RUNNING.slice(0, 40))).toBeNull();
    expect(parseMeta("a", "")).toBeNull();
    expect(parseMeta("a", "[]")).toBeNull();
    expect(parseMeta("a", '{"agentType":3}')).toBeNull();
  });
});

describe("times and stat", () => {
  test("finished uses meta mtime and transcript birth", () => {
    const t = recordTimes({ birth: 1, mtime: 2000 }, { birth: 10, mtime: 1900 }, true);
    expect(t).toEqual({ createdAt: 1, startedAt: 10, endedAt: 2000 });
  });
  test("unfinished uses transcript mtime as last activity", () => {
    expect(recordTimes({ birth: 1, mtime: 1800 }, { birth: 10, mtime: 1900 }, false).endedAt).toBe(1900);
  });
  test("without transcript falls back to meta", () => {
    const t = recordTimes({ birth: 1, mtime: 1800 }, undefined, false);
    expect(t.startedAt).toBe(1);
    expect(t.endedAt).toBe(1800);
  });
  test("parseStat darwin output, birth 0 -> mtime", () => {
    const m = parseStat(fx("stat-darwin.txt"));
    expect(m.get("agent-aaa.meta.json")).toEqual({ birth: 1700000000000, mtime: 1700000100000 });
    expect(m.get("agent-aaa.jsonl")).toEqual({ birth: 1700000300000, mtime: 1700000300000 });
    expect(m.size).toBe(3);
    expect(parseStat("garbage\n\n").size).toBe(0);
  });
  test("statCommand per platform", () => {
    expect(statCommand("darwin", "/d")[1][1]).toContain("stat -f '%B %m %N'");
    expect(statCommand("linux", "/d")[1][1]).toContain("stat -c '%W %Y %n'");
    expect(statCommand("win32", "/d")).toBeNull();
    expect(statCommand("linux", "/d")[1].slice(2)).toEqual(["sh", "/d"]);
  });
});

describe("attribution", () => {
  test("grepArgs only for nested records with a tool id", () => {
    expect(grepArgs([rec("a", false, { toolUseId: "t1" }), rec("b", false, { spawnDepth: 2 })], "/d")).toBeNull();
    const [cmd, args] = grepArgs([rec("c", false, { toolUseId: "toolu_N", spawnDepth: 2 })], "/d");
    expect(cmd).toBe("sh");
    expect(args.slice(2)).toEqual(["sh", "/d", "-e", "toolu_N"]);
  });
  test("nested hit attributes parent, own file excluded", () => {
    const recs = [rec("c", false, { toolUseId: "toolu_NEST", spawnDepth: 2 })];
    expect(parentsFromGrep(fx("grep-output.txt"), recs).get("c")).toBe("p");
  });
  test("unattributable is null", () => {
    const recs = [rec("c", false, { toolUseId: "toolu_X", spawnDepth: 3 })];
    expect(parentsFromGrep(fx("grep-output.txt"), recs).get("c")).toBeNull();
  });
  test("only own file matches -> null", () => {
    const recs = [rec("c", false, { toolUseId: "toolu_NEST", spawnDepth: 2 })];
    expect(parentsFromGrep("agent-c.jsonl:toolu_NEST\n", recs).get("c")).toBeNull();
  });
  test("depth one stays root even when a sibling matches", () => {
    const recs = [rec("a", false, { toolUseId: "toolu_NEST", spawnDepth: 1 }), rec("b", false, { spawnDepth: 2 })];
    const m = parentsFromGrep(fx("grep-output.txt"), recs);
    expect(m.get("a")).toBeNull();
    expect(m.get("b")).toBeNull();
  });
});

describe("reconcile", () => {
  test("running has no end, done carries record end", () => {
    const r = rec("a", false, { startedAt: 100, endedAt: 160 });
    let out = run({ records: [r], now: 5 });
    expect(out[0].startedAt).toBe(100);
    expect(out[0].endedAt).toBeNull();
    out = run({ previous: out, records: [{ ...r, finished: true }], now: 6 });
    expect(out[0].state).toBe("done");
    expect(out[0].endedAt).toBe(160);
    const hist = reconcileHistory({ records: [{ ...r, finished: true }], parentLive: true });
    expect(hist[0].endedAt).toBe(160);
    const h2 = reconcileHistory({ records: [r], parentLive: true });
    expect(h2[0].state).toBe("running");
    expect(h2[0].endedAt).toBeNull();
    const h3 = reconcileHistory({ records: [{ ...r, createdAt: 100 }], parentLive: true, sessionObservedAt: 500 });
    expect(h3[0].state).toBe("interrupted");
    expect(h3[0].endedAt).toBe(160);
  });
  test("not live yields empty even with lingering done", () => {
    expect(run({ previous: [sub("a", "done", { doneAt: 0 })], records: [rec("b")], parentLive: false })).toEqual([]);
  });
  test("unfinished is running", () => {
    expect(run({ records: [rec("a")] })[0].state).toBe("running");
  });
  test("resume leftover is filtered", () => {
    const t = 1000;
    const old = rec("old", false, { createdAt: t - 10 });
    const out = run({
      records: [old, rec("new", false, { createdAt: t + 1 }), rec("at", false, { createdAt: t }), rec("unknown")],
      sessionObservedAt: t,
    });
    expect(ids(out)).toEqual(["unknown", "at", "new"]);
    expect(run({ records: [old] })).toHaveLength(1);
  });
  test("finished at first sight is hidden", () => {
    expect(run({ records: [rec("a", true)] })).toEqual([]);
  });
  test("running to done records now", () => {
    const out = run({ previous: [sub("a", "running")], records: [rec("a", true)], now: 77 });
    expect(out[0]).toMatchObject({ state: "done", doneAt: 77 });
  });
  test("done keeps original doneAt", () => {
    const out = run({ previous: [sub("a", "done", { doneAt: 10 })], records: [rec("a", true)], now: 5000 });
    expect(out[0].doneAt).toBe(10);
  });
  test("vanished records: running dropped, done kept", () => {
    const out = run({ previous: [sub("r", "running"), sub("d", "done", { doneAt: 0 })] });
    expect(ids(out)).toEqual(["d"]);
  });
  test("linger kept then pruned", () => {
    const list = [sub("d", "done", { doneAt: 1000 }), sub("r", "running")];
    expect(pruneDone(list, 1000 + DONE_LINGER_MS - 1)).toHaveLength(2);
    expect(ids(prune(list, 1000 + DONE_LINGER_MS, DONE_LINGER_MS))).toEqual(["r"]);
    expect(pruneDone([sub("r", "running")], 999999)).toHaveLength(1);
  });
  test("history keeps finished, running and interrupted", () => {
    const t = 1000;
    const out = reconcileHistory({
      records: [rec("new", false, { createdAt: t + 1 }), rec("old", false, { createdAt: t - 10 }),
        rec("fin", true, { createdAt: t - 20 }), rec("unknown")],
      parentLive: true, sessionObservedAt: t,
    });
    expect(out.map((s) => [s.id, s.state])).toEqual([
      ["unknown", "running"], ["fin", "finished"], ["old", "interrupted"], ["new", "running"],
    ]);
    expect(reconcileHistory({ records: [rec("a")], parentLive: true })[0].state).toBe("running");
  });
  test("history empty when parent not live", () => {
    expect(reconcileHistory({ records: [rec("a", true)], parentLive: false })).toEqual([]);
  });
  test("history attributes parents", () => {
    const out = reconcileHistory({ records: [rec("parent", true), rec("child")], parentLive: true,
      parents: new Map([["child", "parent"]]) });
    expect(out.find((s) => s.id === "child").parent).toBe("parent");
  });
  test("parent kept only when present", () => {
    const parents = new Map([["child", "parent"], ["orphan", "missing"], ["selfref", "selfref"], ["root", null]]);
    const out = run({ records: ["parent", "child", "orphan", "selfref", "root"].map((i) => rec(i)), parents });
    const p = (id) => out.find((s) => s.id === id).parent;
    expect(p("child")).toBe("parent");
    for (const id of ["orphan", "selfref", "root", "parent"]) expect(p(id)).toBeNull();
  });
  test("parent cycle is broken", () => {
    const out = run({ records: [rec("a"), rec("b")], parents: new Map([["a", "b"], ["b", "a"]]) });
    expect(out.every((s) => s.parent === null)).toBe(true);
  });
  test("order is createdAt then id", () => {
    const out = run({ records: [rec("a", false, { createdAt: 101 }), rec("z", false, { createdAt: 100 }), rec("m", false, { createdAt: 100 })] });
    expect(ids(out)).toEqual(["m", "z", "a"]);
  });
  test("done child with lingering parent keeps parent", () => {
    const out = run({ previous: [sub("p", "done", { doneAt: 0 }), sub("c", "running")], records: [rec("c")],
      parents: new Map([["c", "p"]]) });
    expect(out).toHaveLength(2);
    expect(out.find((s) => s.id === "c").parent).toBe("p");
  });
  test("duplicate record id: first wins", () => {
    expect(run({ records: [rec("a"), { ...rec("a"), description: "dup" }] })).toHaveLength(1);
  });
});

describe("real meta shapes", () => {
  test("current meta with extra keys parses", () => {
    const text = '{"agentType":"general-purpose","isBuiltIn":true,"description":"Wave","toolUseId":"toolu_01x","spawnDepth":1,"requestShape":"background","requestNonInteractive":true,"model":"sonnet","pickedEffortModel":"claude-opus-5-5","finished":true,"worktreePath":"/w","spawnedWithWorktree":true,"worktreeBranch":"b"}';
    expect(parseMeta("a", text)).toMatchObject({ kind: "general-purpose", background: true, finished: true, spawnDepth: 1 });
  });
  test("stoppedByUser without finished counts as finished", () => {
    const text = '{"agentType":"general-purpose","description":"d","toolUseId":"toolu_1","spawnDepth":1,"requestShape":"background","stoppedByUser":true}';
    expect(parseMeta("a", text).finished).toBe(true);
  });
});
