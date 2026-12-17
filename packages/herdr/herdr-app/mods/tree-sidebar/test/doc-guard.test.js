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
