import { describe, expect, test } from "bun:test";
import { FRESH_KEY, SEEN_KEY, failureToast, makeEzJobs, newDone, newFailures, running, seenFolder } from "../ez-jobs.js";

const job = (id, over = {}) => ({
  id, kind: "create", status: "failed", session_name: `s-${id}`, error: "boom", log: `/j/${id}.log`,
  repo_path: "/r", path: null, stage: null, ...over,
});

describe("job filters", () => {
  test("newFailures: failed creates not seen yet", () => {
    const jobs = [job("a"), job("b", { status: "running" }), job("c", { kind: "delete" }), job("d"), job("e", { status: "done" })];
    expect(newFailures(jobs, new Set(["d"])).map((j) => j.id)).toEqual(["a"]);
    expect(newFailures(undefined, new Set())).toEqual([]);
  });
  test("newDone: finished creates with a checkout, not seen yet", () => {
    const jobs = [job("a", { status: "done", path: "/w/a" }), job("b", { status: "done" }), job("c", { status: "done", path: "/w/c" })];
    expect(newDone(jobs, new Set(["c"])).map((j) => j.id)).toEqual(["a"]);
  });
  test("running: creates in progress with their repo", () => {
    const jobs = [job("a", { status: "running", stage: "git-worktree" }), job("b", { status: "running", repo_path: null }), job("c", { status: "running", kind: "delete" })];
    expect(running(jobs)).toEqual([{ id: "a", name: "s-a", repoPath: "/r", stage: "git-worktree" }]);
  });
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
    exec, watchFolder: () => Promise.resolve(["/jobs/x.json"]), notify: (t) => toasts.push(t.title), home: "/h",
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

  test("falls back to ~/.cargo/bin/ez, and stops when there is no ez", async () => {
    const tried = [];
    const exec = async (cmd) => { tried.push(cmd); return { code: 127, stdout: "" }; };
    await makeEzJobs({ exec, watchFolder: () => Promise.resolve([]), notify: () => {}, home: "/h", sleep: async () => {}, shared: () => undefined, setShared: () => {} }).run();
    expect(tried).toEqual(["ez", "/h/.cargo/bin/ez"]);
  });
});

describe("makeEzJobs watch failures", () => {
  test("a watch that fails waits for the sleep instead of spinning", async () => {
    let loads = 0, sleeps = 0, wake;
    const exec = async () => { loads++; return { code: 0, stdout: JSON.stringify({ dir: "/missing", jobs: [] }) }; };
    const ez = makeEzJobs({
      exec, watchFolder: () => Promise.reject(new Error("no such folder")), notify: () => {}, home: "/h",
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
