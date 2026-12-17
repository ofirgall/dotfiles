import { describe, expect, test } from "bun:test";
import { guardDoc } from "../doc-guard.js";

// An in-memory doc with the update() semantics of agent-model/hc-doc.js.
function memDoc(value) {
  const writes = [];
  return {
    writes,
    async update(name, fn) {
      const next = await fn(value);
      if (next === undefined) return value;
      value = next;
      writes.push(next);
      return next;
    },
  };
}

describe("guardDoc", () => {
  test("a higher v is not written, and refused once per attempt", async () => {
    const inner = memDoc({ v: 2, extra: 1 });
    const refused = [];
    const doc = guardDoc(inner, (name, v) => refused.push([name, v]));
    const out = await doc.update("d", (v) => ({ ...v, x: 1 }));
    expect(inner.writes).toEqual([]);
    expect(out).toEqual({ v: 2, extra: 1 });
    expect(refused).toEqual([["d", 2]]);
  });
  test("the same or a lower v, or no v, is written", async () => {
    for (const start of [{ v: 1, a: 1 }, { v: 0, a: 1 }, { a: 1 }, null]) {
      const inner = memDoc(start);
      const doc = guardDoc(inner, () => { throw new Error("refused"); });
      await doc.update("d", (v) => ({ ...(v || {}), v: 1, x: 1 }));
      expect(inner.writes.length).toBe(1);
    }
  });
  test("unknown fields survive an update that spreads the value", async () => {
    const inner = memDoc({ v: 1, future: { a: [1] }, spaces: { s: { future2: true, skip: true } } });
    const doc = guardDoc(inner);
    await doc.update("d", (v) => ({ ...v, lease: 1 }));
    expect(inner.writes[0].future).toEqual({ a: [1] });
    expect(inner.writes[0].spaces.s.future2).toBe(true);
  });
});

import { makePoller } from "../agent-model/pr-poller.js";

describe("poller with a guarded doc", () => {
  test("a doc with a higher v is not written and the poller does not poll", async () => {
    const stored = { v: 2, repos: {} };
    const writes = [];
    const inner = { async update(_n, fn) { const n = await fn(stored); if (n === undefined) return stored; writes.push(n); return n; } };
    let refused = 0;
    const calls = [];
    const poller = makePoller({ exec: async (...a) => { calls.push(a); return { code: 1, stdout: "", stderr: "" }; }, doc: guardDoc(inner, () => refused++), now: () => 1000 });
    const r = await poller.cycle({ me: "m", spaces: [], props: {} });
    expect(writes).toEqual([]);
    expect(r.polled).toBe(false);
    expect(refused).toBe(1);
    expect(calls).toEqual([]);
  });
  test("a v 1 doc is written with unknown fields kept", async () => {
    let stored = { v: 1, future: "keep", repos: {} };
    const inner = { async update(_n, fn) { const n = await fn(stored); if (n === undefined) return stored; stored = n; return n; } };
    const poller = makePoller({ exec: async () => ({ code: 1, stdout: "", stderr: "" }), doc: guardDoc(inner, undefined, { knownKeys: ["v", "lease", "polled_at", "rate", "error", "repos", "details_full_at"] }), now: () => 1000 });
    await poller.cycle({ me: "m", spaces: [], props: {} });
    expect(stored.lease.owner).toBe("m");
    expect(stored.future).toBe("keep");
  });
});
