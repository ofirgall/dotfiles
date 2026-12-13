import { describe, expect, test } from "bun:test";
import { makeActivity } from "../activity.js";

const T = "/proj/s1.jsonl";
const SDIR = "/proj/s1/subagents";

function deferred() {
  let resolve;
  const p = new Promise((r) => (resolve = r));
  return { p, resolve };
}

// A fake watchFolder: each call returns a controllable promise with cancel().
function makeWatcher() {
  const calls = [];
  const watchFolder = (dir) => {
    const d = deferred();
    const p = d.p;
    p.cancel = () => d.resolve([]);
    calls.push({ dir, fire: (paths = [dir + "/x"]) => d.resolve(paths), p });
    return p;
  };
  return { watchFolder, calls };
}

function stubs() {
  const log = [];
  class ShellLog {
    constructor() { this.fed = []; log.push("new"); }
    reset() { this.fed = []; log.push("reset"); }
    feed(t) { this.fed.push(t); }
    feedLines(ls) { if (ls.length) this.fed.push(ls.join("\n") + "\n"); }
    records() { return this.fed.join("").split("\n").filter(Boolean).map((l) => ({ id: l, command: l, status: "running", startedAt: 1, endedAt: null })); }
  }
  const claude = {
    subagentDir: (t) => (t === T ? SDIR : null),
    metaId: (n) => (n.startsWith("agent-") && n.endsWith(".meta.json") ? n.slice(6, -10) : null),
    parseMeta: (id, text) => { try { return { id, ...JSON.parse(text), finished: false, toolUseId: null, spawnDepth: 1 }; } catch { return null; } },
    recordTimes: () => ({ createdAt: 1, startedAt: 1, endedAt: 2 }),
    statCommand: () => ["stat", []],
    parseStat: () => new Map(),
    grepArgs: () => null,
    parentsFromGrep: (_o, recs) => new Map(recs.map((r) => [r.id, r.parentId ?? null])),
    reconcile: ({ records, parents }) => records.map((r) => ({ id: r.id, kind: "k", description: r.description, parent: parents.get(r.id), state: "running", startedAt: 1, endedAt: null, doneAt: null })),
    history: ({ records }) => records.map((r) => ({ id: r.id, kind: "k", description: r.description, parent: null, state: "finished", startedAt: 1, endedAt: 2 })),
    prune: (l) => l,
  };
  const shells = {
    ShellLog,
    reconcileShells: ({ records }) => records.map((r) => ({ ...r, state: "running", doneAt: null })),
    reconcileShellHistory: ({ records }) => records.map((r) => ({ ...r, state: "done" })),
    pruneDoneShells: (l) => l,
  };
  const timing = { rowTiming: (s) => "t:" + s };
  return { claude, shells, timing, log };
}

function setup(over = {}) {
  const w = makeWatcher();
  const s = stubs();
  const sleeps = [];
  const files = { [T]: "", ...over.files };
  const metas = over.metas || {};
  const execCalls = [];
  const deps = {
    watchFolder: w.watchFolder,
    exec: async (cmd, args) => {
      execCalls.push([cmd, args]);
      if (cmd === "sh" && String(args[1]).startsWith("wc -c")) {
        const f = args[3];
        const off = Number(args[4]) - 1;
        const buf = Buffer.from(files[f] ?? "");
        return { code: 0, stdout: buf.length + "\n" + buf.subarray(off).toString(), stderr: "" };
      }
      return { code: 0, stdout: "", stderr: "" };
    },
    readdir: async () => Object.keys(metas).map((id) => `agent-${id}.meta.json`),
    readFile: async (p) => {
      const m = /agent-(.+)\.meta\.json$/.exec(p);
      if (m && metas[m[1]] !== undefined) return metas[m[1]];
      throw new Error("ENOENT");
    },
    now: () => 1000,
    sleep: async (ms) => { sleeps.push(ms); },
    platform: "darwin",
    cfg: {},
    claude: s.claude,
    shells: s.shells,
    timing: s.timing,
  };
  const act = makeActivity(deps);
  return { act, w, s, files, metas, sleeps, execCalls };
}

describe("activity", () => {
  test("sync watches the transcript's folder once and skips remote addresses", () => {
    const { act, w } = setup();
    act.sync([
      { address: "t1", transcript: T, startedAt: 0 },
      { address: "t2", transcript: "/proj/s2.jsonl", startedAt: 0 },
      { address: "m/t3", transcript: "/other/s3.jsonl", startedAt: 0 },
      { address: "t4", transcript: null },
    ]);
    expect(w.calls.map((c) => c.dir)).toEqual(["/proj"]);
    act.close();
  });

  test("a watch wake debounces 250 ms, reads and resolves waitForChange", async () => {
    const { act, w, files, metas, sleeps } = setup({ metas: { a: '{"description":"do it"}' } });
    files[T] = "s1\n";
    act.sync([{ address: "t1", transcript: T, startedAt: 0 }]);
    const changed = act.waitForChange();
    await changed; // initial refresh from sync
    expect(sleeps[0]).toBe(250);
    let snap = act.snapshot("t1");
    expect(snap.shells.map((s) => s.command)).toEqual(["s1"]);
    expect(snap.current.map((s) => s.description)).toEqual(["do it"]);
    expect(snap.current[0].timing).toBe("t:running");
    expect(snap.hasRunning).toBe(true);

    files[T] = "s1\ns2\n";
    const next = act.waitForChange();
    w.calls[0].fire();
    await next;
    snap = act.snapshot("t1");
    expect(snap.shells.map((s) => s.command)).toEqual(["s1", "s2"]);
    act.close();
  });

  test("re-arms the watch after each wake", async () => {
    const { act, w } = setup();
    act.sync([{ address: "t1", transcript: T, startedAt: 0 }]);
    await act.waitForChange();
    expect(w.calls.length).toBe(1);
    const next = act.waitForChange();
    w.calls[0].fire();
    await next;
    expect(w.calls.length).toBe(2);
    expect(w.calls[1].dir).toBe("/proj");
    act.close();
  });

  test("a rewritten transcript resets the shell log", async () => {
    const { act, w, files, s } = setup();
    files[T] = "aaaa\nbbbb\n";
    act.sync([{ address: "t1", transcript: T, startedAt: 0 }]);
    await act.waitForChange();
    files[T] = "c\n";
    const next = act.waitForChange();
    w.calls[0].fire();
    await next;
    expect(act.snapshot("t1").shells.map((x) => x.command)).toEqual(["c"]);
    expect(s.log).toContain("reset");
    act.close();
  });

  test("malformed meta is skipped, children nest under parents", async () => {
    const { act } = setup({
      metas: { p: '{"description":"parent"}', c: '{"description":"child","parentId":"p"}', bad: "{trunc" },
    });
    act.sync([{ address: "t1", transcript: T, startedAt: 0 }]);
    await act.waitForChange();
    const rows = act.snapshot("t1").current;
    expect(rows.map((r) => [r.description, r.depth])).toEqual([["parent", 0], ["child", 1]]);
    act.close();
  });

  test("untracking cancels the watch and clears the snapshot", async () => {
    const { act, w } = setup();
    act.sync([{ address: "t1", transcript: T, startedAt: 0 }]);
    await act.waitForChange();
    act.sync([]);
    await Promise.resolve();
    expect(act.snapshot("t1")).toEqual({ current: [], history: [], shells: [], historyShells: [], hasRunning: false });
    expect(w.calls.length).toBe(1);
    act.close();
  });

  test("a rejected watch is retried on the next sync", async () => {
    let n = 0;
    const base = setup();
    const act = makeActivity({
      ...{
        watchFolder: () => { n++; return Promise.reject(new Error("limit")); },
        exec: async () => ({ code: 1, stdout: "", stderr: "" }),
        readdir: async () => [], readFile: async () => "", now: () => 0, sleep: async () => {}, platform: "darwin",
        claude: base.s.claude, shells: base.s.shells, timing: base.s.timing,
      },
    });
    act.sync([{ address: "t1", transcript: T, startedAt: 0 }]);
    await new Promise((r) => setTimeout(r, 5));
    act.sync([{ address: "t1", transcript: T, startedAt: 0 }]);
    expect(n).toBe(2);
    act.close();
  });

  test("close cancels watches", () => {
    const { act, w } = setup();
    act.sync([{ address: "t1", transcript: T, startedAt: 0 }]);
    act.close();
    expect(act.snapshot("t1").hasRunning).toBe(false);
    act.sync([{ address: "t1", transcript: T, startedAt: 0 }]);
    expect(w.calls.length).toBe(1);
  });

  test("a new session start for the same transcript starts over; shell rows carry kind and description", async () => {
    const { act, files } = setup();
    files[T] = "s1\n";
    act.sync([{ address: "t1", transcript: T, startedAt: 5 }]);
    await act.waitForChange();
    expect(act.snapshot("t1").shells[0]).toMatchObject({ command: "s1", kind: "shell", description: "" });
    act.sync([{ address: "t1", transcript: T, startedAt: 9 }]);
    expect(act.snapshot("t1").shells).toEqual([]);
    act.close();
  });

  test("without claude.started the transcript's birth time is the resume cutoff", async () => {
    const seen = [];
    const base = setup();
    const act = makeActivity({
      watchFolder: base.w.watchFolder,
      exec: async (cmd, args) => {
        if (String(args[1]).startsWith("stat -f %B")) return { code: 0, stdout: "1700000000\n", stderr: "" };
        return { code: 0, stdout: "0\n", stderr: "" };
      },
      readdir: async () => [], readFile: async () => "", now: () => 0, sleep: async () => {}, platform: "darwin",
      claude: base.s.claude,
      shells: { ...base.s.shells, reconcileShells: (o) => { seen.push(o.sessionObservedAt); return []; } },
      timing: base.s.timing,
    });
    act.sync([{ address: "t1", transcript: T }]);
    await act.waitForChange();
    expect(seen[0]).toBe(1700000000000);
    act.close();
  });
});
