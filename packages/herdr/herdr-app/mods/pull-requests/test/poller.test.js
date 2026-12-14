import { test, expect } from "bun:test";
import { makePoller, fit, pollIntervalMs, DOC_NAME } from "../poller.js";

const T0 = Date.UTC(2026, 0, 10, 12, 0, 0);

// In-memory doc with the same update semantics as doc.js.
function fakeDoc(initial = null) {
  let value = initial;
  let version = initial ? 1 : 0;
  return {
    get value() { return value; },
    async get() { return { value, version }; },
    async update(name, fn) {
      expect(name).toBe(DOC_NAME);
      const next = await fn(value);
      if (next === undefined) return value;
      value = JSON.parse(JSON.stringify(next));
      version++;
      return value;
    },
  };
}

const node = (number, created) => ({
  number, title: "PR " + number, url: "https://github.com/o/r/pull/" + number, isDraft: false,
  createdAt: created, updatedAt: "2026-01-05T00:00:00Z", mergeable: "MERGEABLE", headRefName: "b" + number,
  headRefOid: "abc", reviewDecision: null, author: { login: "me" }, mergeQueueEntry: null,
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS", contexts: { checkRunCountsByState: [{ state: "SUCCESS", count: 2 }] } } } }] },
});
const rateLimit = { cost: 1, remaining: 4000, resetAt: "2026-01-10T13:00:00Z" };
const detailNode = { reviewRequests: { totalCount: 0 }, latestOpinionatedReviews: { nodes: [] }, reviewThreads: { nodes: [] },
  commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [{ __typename: "CheckRun", name: "build", conclusion: "FAILURE", status: "COMPLETED", detailsUrl: "u" }] } } } }] } };

// exec fake: git remotes by folder, gh answers by document kind.
function fakeExec(opts = {}) {
  const calls = [];
  const exec = async (cmd, args, o) => {
    calls.push({ cmd, args, o });
    if (cmd === "git") {
      const folder = args[1];
      const remote = (opts.remotes || {})[folder];
      return remote ? { code: 0, stdout: remote + "\n", stderr: "" } : { code: 128, stdout: "", stderr: "no" };
    }
    if (cmd === "gh" || cmd === "ghx") {
      if (opts.ghMissing) throw new Error("No such file or directory");
      const q = args[0] === "api" && args[1] === "graphql" ? args[3] : "";
      if (args[1] === "rate_limit") return { code: 0, stdout: JSON.stringify({ resources: { graphql: { remaining: 100, reset: 1 } } }), stderr: "" };
      if (q.includes("fragment Detail")) {
        if (opts.detailFail) return { code: 1, stdout: "", stderr: "boom" };
        return { code: 0, stdout: JSON.stringify({ data: { rateLimit, d0: { p1: detailNode, p2: detailNode } } }), stderr: "" };
      }
      if (opts.listing) return opts.listing(q);
      return { code: 0, stdout: JSON.stringify({ data: { viewer: { login: "me" }, rateLimit, r0: { nodes: [node(1, "2026-01-01"), node(2, "2026-01-02")] }, r1: { nodes: [] }, r2: { nodes: [] }, r3: { nodes: [] } } }), stderr: "" };
    }
    throw new Error("unexpected " + cmd);
  };
  return { exec, calls, gh: () => calls.filter((c) => c.cmd === "gh") };
}

const spaces = [
  { folder: "/a", machine: null }, { folder: "/a", machine: null },
  { folder: "/wt", machine: null }, { folder: "/other", machine: null }, { folder: "/nogit", machine: null },
];
const remotes = { "/a": "git@github.com:o/r.git", "/wt": "https://github.com/o/r", "/other": "git@github.com:p/q.git" };
const props = { poll_seconds: 60, merged_hours: 5, user: "@me" };

test("a poll derives deduped repos from remotes and publishes the doc", async () => {
  const d = fakeDoc();
  const f = fakeExec({ remotes });
  let now = T0;
  const p = makePoller({ exec: f.exec, doc: d, now: () => now });
  const r = await p.cycle({ me: "w1", spaces, props });
  expect(r.polled).toBe(true);
  expect(r.delayMs).toBe(60000);
  const remoteCalls = f.calls.filter((c) => c.cmd === "git");
  expect(remoteCalls).toHaveLength(4); // /a once
  expect(remoteCalls[0].args).toEqual(["-C", "/a", "remote", "get-url", "origin"]);
  const v = d.value;
  expect(Object.keys(v.repos)).toEqual(["o/r", "p/q"]);
  expect(v.lease).toEqual({ owner: "w1", expires: T0 + 180000 });
  expect(v.polled_at).toBe(T0);
  expect(v.rate.remaining).toBe(4000);
  expect(v.repos["o/r"].open.map((p) => p.number)).toEqual([1, 2]);
  expect(v.repos["o/r"].open[0].checks).toEqual([{ name: "build", state: "fail", url: "u" }]);
  expect(v.error).toBeNull();
  // listing + details, nothing per PR
  expect(f.gh().length).toBe(2);
});

test("the second cycle fetches only the listing when nothing changed; a full refresh redoes details", async () => {
  const d = fakeDoc();
  const f = fakeExec({ remotes });
  let now = T0;
  const p = makePoller({ exec: f.exec, doc: d, now: () => now });
  await p.cycle({ me: "w1", spaces, props });
  const before = f.gh().length;
  now += 60000;
  await p.cycle({ me: "w1", spaces, props });
  expect(f.gh().length - before).toBe(1);
  expect(d.value.repos["o/r"].open[0].checks).toHaveLength(1); // cached details applied
  now += 15 * 60000;
  const b2 = f.gh().length;
  await p.cycle({ me: "w1", spaces, props });
  expect(f.gh().length - b2).toBe(2);
});

test("a cold poller reuses the doc's details: a restart refetches only the listing", async () => {
  const d = fakeDoc();
  const f = fakeExec({ remotes });
  let now = T0;
  await makePoller({ exec: f.exec, doc: d, now: () => now }).cycle({ me: "w1", spaces, props });
  expect(d.value.repos["o/r"].open[0].detail_fp).toBeTruthy();
  expect(d.value.details_full_at).toBe(T0);
  // A new poller (a reload) on the same doc, after the lease ran out.
  now += 200000;
  const g = fakeExec({ remotes });
  await makePoller({ exec: g.exec, doc: d, now: () => now }).cycle({ me: "w2", spaces, props });
  const docs = g.gh().map((c) => c.args[3]);
  expect(docs.some((q) => q.includes("fragment Detail"))).toBe(false);
  expect(d.value.repos["o/r"].open[0].checks).toHaveLength(1);
});

test("only one poller holds the lease", async () => {
  const d = fakeDoc();
  const f1 = fakeExec({ remotes });
  const f2 = fakeExec({ remotes });
  const now = () => T0;
  const a = makePoller({ exec: f1.exec, doc: d, now });
  const b = makePoller({ exec: f2.exec, doc: d, now });
  expect((await a.cycle({ me: "a", spaces, props })).polled).toBe(true);
  const rb = await b.cycle({ me: "b", spaces, props });
  expect(rb.polled).toBe(false);
  expect(f2.gh()).toHaveLength(0);
  expect(rb.delayMs).toBeGreaterThanOrEqual(5000);
  expect(d.value.lease.owner).toBe("a");
});

test("an expired lease is taken over", async () => {
  const d = fakeDoc({ v: 1, lease: { owner: "a", expires: T0 - 1 }, repos: {} });
  const f = fakeExec({ remotes });
  const p = makePoller({ exec: f.exec, doc: d, now: () => T0 });
  expect((await p.cycle({ me: "b", spaces, props })).polled).toBe(true);
  expect(d.value.lease.owner).toBe("b");
});

test("a failed repo keeps its previous PRs and shows its error", async () => {
  const old = { open: [{ number: 9, title: "old", url: "u", checks: [], threads: { human: 0, bot: 0 } }], merged: [], error: null };
  const d = fakeDoc({ v: 1, lease: { owner: "w1", expires: T0 + 1 }, repos: { "o/r": old } });
  const f = fakeExec({
    remotes: { "/a": "git@github.com:o/r.git" },
    listing: () => ({ code: 0, stdout: JSON.stringify({ errors: [{ message: "Could not resolve to a Repository" }], data: { viewer: { login: "me" }, rateLimit, r0: null, r1: null } }), stderr: "" }),
  });
  const p = makePoller({ exec: f.exec, doc: d, now: () => T0 });
  await p.cycle({ me: "w1", spaces: [{ folder: "/a", machine: null }], props });
  const repo = d.value.repos["o/r"];
  expect(repo.open.map((x) => x.number)).toEqual([9]);
  expect(repo.error).toContain("Could not resolve");
});

test("a failed gh run keeps everything and backs off", async () => {
  const old = { open: [{ number: 9 }], merged: [], error: null };
  const d = fakeDoc({ v: 1, lease: { owner: "w1", expires: T0 + 1 }, repos: { "o/r": old } });
  const f = fakeExec({ remotes: { "/a": "git@github.com:o/r.git" }, listing: () => ({ code: 1, stdout: "", stderr: "HTTP 502\n" }) });
  const p = makePoller({ exec: f.exec, doc: d, now: () => T0 });
  const r = await p.cycle({ me: "w1", spaces: [{ folder: "/a", machine: null }], props });
  expect(d.value.repos["o/r"].open[0].number).toBe(9);
  expect(d.value.error).toBe("HTTP 502");
  expect(r.delayMs).toBe(60000);
  const r2 = await p.cycle({ me: "w1", spaces: [{ folder: "/a", machine: null }], props });
  expect(r2.delayMs).toBe(120000);
  const r3 = await p.cycle({ me: "w1", spaces: [{ folder: "/a", machine: null }], props });
  expect(r3.delayMs).toBe(240000);
});

test("a rate limit is announced and waits for the refill", async () => {
  const d = fakeDoc();
  const f = fakeExec({
    remotes: { "/a": "git@github.com:o/r.git" },
    listing: () => ({ code: 1, stdout: "", stderr: "API rate limit exceeded\n" }),
  });
  const p = makePoller({ exec: f.exec, doc: d, now: () => T0 });
  const r = await p.cycle({ me: "w1", spaces: [{ folder: "/a", machine: null }], props });
  expect(d.value.error).toContain("rate limit");
  expect(r.delayMs).toBeGreaterThanOrEqual(60000);
});

test("a nearly empty budget in the doc blocks polling until the refill", async () => {
  const d = fakeDoc({ v: 1, rate: { remaining: 10, reset_at: T0 + 600000 }, repos: {} });
  const f = fakeExec({ remotes });
  const p = makePoller({ exec: f.exec, doc: d, now: () => T0 });
  const r = await p.cycle({ me: "w1", spaces, props });
  expect(r.polled).toBe(false);
  expect(f.gh()).toHaveLength(0);
  expect(r.delayMs).toBe(605000);
});

test("gh missing is reported once and the doc says so", async () => {
  const d = fakeDoc();
  const f = fakeExec({ remotes, ghMissing: true });
  const p = makePoller({ exec: f.exec, doc: d, now: () => T0 });
  const r1 = await p.cycle({ me: "w1", spaces, props });
  expect(r1.events.map((e) => e.kind)).toEqual(["gh-missing"]);
  expect(d.value.error).toContain("gh not found");
  const r2 = await p.cycle({ me: "w1", spaces, props });
  expect(r2.events).toEqual([]);
});

test("explicit repos override the spaces; the gh binary is a prop", async () => {
  const d = fakeDoc();
  const f = fakeExec({ remotes });
  const p = makePoller({ exec: f.exec, doc: d, now: () => T0 });
  await p.cycle({ me: "w1", spaces, props: { ...props, repos: ["x/y", "bad slug"], gh: "ghx" } });
  expect(f.calls.filter((c) => c.cmd === "git")).toHaveLength(0);
  expect(f.calls.every((c) => c.cmd === "ghx")).toBe(true);
  expect(Object.keys(d.value.repos)).toEqual(["x/y"]);
});

test("remotes are cached between cycles", async () => {
  const d = fakeDoc();
  const f = fakeExec({ remotes });
  let now = T0;
  const p = makePoller({ exec: f.exec, doc: d, now: () => now });
  await p.cycle({ me: "w1", spaces, props });
  now += 60000;
  await p.cycle({ me: "w1", spaces, props });
  expect(f.calls.filter((c) => c.cmd === "git")).toHaveLength(4);
});

test("fit drops checks, merged PRs and then open PRs to stay under the cap", () => {
  const pr = (n) => ({ number: n, title: "x".repeat(100), checks: [{ name: "n".repeat(100), state: "fail", url: null }] });
  const mk = () => ({ repos: { "o/r": { open: [pr(1), pr(2), pr(3)], merged: [pr(4)], error: null } } });
  const size = (v) => JSON.stringify(v).length;
  const full = mk();
  expect(fit(full, 1e6).repos["o/r"].open[0].checks).toHaveLength(1);
  const a = fit(mk(), size(mk()) - 50);
  expect(a.repos["o/r"].open[0].checks).toEqual([]);
  expect(a.repos["o/r"].merged).toHaveLength(1);
  const b = fit(mk(), 330);
  expect(b.repos["o/r"].merged).toEqual([]);
  expect(size(b)).toBeLessThanOrEqual(330);
  expect(b.repos["o/r"].open.length).toBeLessThan(3);
});

test("pollIntervalMs clamps", () => {
  expect(pollIntervalMs({})).toBe(120000);
  expect(pollIntervalMs({ poll_seconds: 1 })).toBe(15000);
  expect(pollIntervalMs({ poll_seconds: 99999 })).toBe(3600000);
});
