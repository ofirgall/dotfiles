import { describe, expect, test } from "bun:test";
import { FRESH_KEY, SEEN_KEY, failureToast, makeEzJobs, seenFolder } from "../ez-jobs.js";

const job = (id, over = {}) => ({
  id, kind: "create", status: "failed", session_name: `s-${id}`, error: "boom", log: `/j/${id}.log`,
  repo_path: "/r", path: null, stage: null, ...over,
});

describe("seenFolder", () => {
  test("seenFolder drops the shown folder, null when it wasn't fresh", () => {
    expect(seenFolder(["/a", "/b"], "/a")).toEqual(["/b"]);
    expect(seenFolder(["/a"], "/c")).toBeNull();
    expect(seenFolder(["/a"], undefined)).toBeNull();
  });
});

describe("failureToast", () => {
  test("names the session, shows the error and opens the log on click", () => {
    expect(failureToast(job("a"))).toEqual({
      title: "Couldn't create s-a", body: "boom", level: "error",
      action: { name: "tab.new", args: { name: "ez s-a", argv: ["less", "+G", "/j/a.log"] } },
    });
    expect(failureToast(job("b", { error: null, log: null }))).toEqual({ title: "Couldn't create s-b", body: "The ez job failed.", level: "error" });
  });
});

// A usable ez for makeEzJobs (agent-model/tools.js detects it for real).
const ezTools = (state = "available") => ({ get: async () => ({ tool: "ez", state, path: "ez" }), invalidate: () => {} });

// Runs makeEzJobs over a scripted series of `ez job list` answers; resolves once they're used up.
async function drive(lists, state = {}) {
  let calls = 0, stop;
  const done = new Promise((r) => { stop = r; });
  const snapshots = [];
  const exec = async () => {
    if (calls >= lists.length) { stop(); await new Promise(() => {}); }
    return { code: 0, stdout: JSON.stringify({ dir: "/jobs", jobs: lists[calls++] }) };
  };
  const toasts = [];
  const ez = makeEzJobs({
    exec, tools: ezTools(), watchFolder: () => Promise.resolve(["/jobs/x.json"]), notify: (t) => toasts.push(t.title),
    sleep: () => new Promise(() => {}), shared: (k) => state[k], setShared: (k, v) => { state[k] = v; },
    changed: () => snapshots.push(ez.creating().map((c) => c.name)),
  });
  ez.run();
  await done;
  return { toasts, state, snapshots };
}

describe("makeEzJobs", () => {
  test("first run ever: what's already finished is old news", async () => {
    const { toasts, state } = await drive([[job("old"), job("olddone", { status: "done", path: "/w/o" })]]);
    expect(toasts).toEqual([]);
    expect(state[FRESH_KEY]).toBeUndefined();
    expect(state[SEEN_KEY]).toEqual(["old", "olddone"]);
  });

  test("a create runs, then finishes: a creating card, then its folder is fresh", async () => {
    const { toasts, state, snapshots } = await drive([
      [],
      [job("n", { status: "running" })],
      [job("n", { status: "done", path: "/w/n" })],
      [job("n", { status: "done", path: "/w/n" })],
    ], { [SEEN_KEY]: [] });
    expect(snapshots).toEqual([["s-n"], []]);
    expect(state[FRESH_KEY]).toEqual(["/w/n"]);
    expect(state[SEEN_KEY]).toEqual(["n"]);
    expect(toasts).toEqual([]);
  });

  test("failures after start are toasted once each; known ones aren't", async () => {
    const { toasts } = await drive([
      [job("old")],
      [job("old"), job("new"), job("run", { status: "running" })],
      [job("old"), job("new"), job("run")],
    ], { [SEEN_KEY]: ["old"] });
    expect(toasts).toEqual(["Couldn't create s-new", "Couldn't create s-run"]);
  });

  test("stops when there is no usable ez, and asks tools to look again when ez fails to start", async () => {
    const tried = [];
    const exec = async (cmd) => { tried.push(cmd); return { code: 127, stdout: "" }; };
    const deps = { exec, watchFolder: () => Promise.resolve([]), notify: () => {}, sleep: async () => {}, shared: () => undefined, setShared: () => {} };
    await makeEzJobs({ ...deps, tools: ezTools("missing") }).run();
    expect(tried).toEqual([]);
    const invalidated = [];
    await makeEzJobs({ ...deps, tools: { ...ezTools(), invalidate: (tool) => invalidated.push(tool) } }).run();
    expect(tried).toEqual(["ez"]);
    expect(invalidated).toEqual(["ez"]);
  });
});

describe("makeEzJobs watch failures", () => {
  test("a watch that fails waits for the sleep instead of spinning", async () => {
    let loads = 0, sleeps = 0, wake;
    const exec = async () => { loads++; return { code: 0, stdout: JSON.stringify({ dir: "/missing", jobs: [] }) }; };
    const ez = makeEzJobs({
      exec, tools: ezTools(), watchFolder: () => Promise.reject(new Error("no such folder")), notify: () => {},
      sleep: () => { sleeps++; return new Promise((r) => { wake = r; }); },
      shared: () => [], setShared: () => {}, changed: () => {},
    });
    ez.run();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    // Only the first load ran; the pass is parked on its one sleep.
    expect(loads).toBe(1);
    expect(sleeps).toBe(1);
    wake();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(loads).toBe(2);
    expect(sleeps).toBe(2);
  });
});
