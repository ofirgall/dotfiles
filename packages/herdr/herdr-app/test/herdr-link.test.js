import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LINK = join(import.meta.dir, "..", "bin", "herdr-link");

// A fake `hc connect`: serves doc.get from STORE (json {name: {value, version}}) and records doc.set requests in SETS.
function fakeHc(dir, store) {
  writeFileSync(join(dir, "store.json"), JSON.stringify(store));
  const hc = join(dir, "hc");
  writeFileSync(hc, `#!/usr/bin/env python3
import sys, json, os
d = os.path.dirname(os.path.abspath(__file__))
req = json.loads(sys.stdin.readline())
store = json.load(open(d + "/store.json"))
if req["method"] == "doc.get":
    cur = store.get(req["params"]["name"], {"value": None, "version": 0})
    print(json.dumps({"jsonrpc": "2.0", "id": req["id"], "result": cur}))
else:
    open(d + "/sets.jsonl", "a").write(json.dumps(req["params"]) + "\\n")
    print(json.dumps({"jsonrpc": "2.0", "id": req["id"], "result": {"version": 2}}))
`);
  chmodSync(hc, 0o755);
  return hc;
}

function run(value) {
  const dir = mkdtempSync(join(tmpdir(), "herdr-link-"));
  const hc = fakeHc(dir, { "herdr.space-meta": { value, version: 1 } });
  const r = Bun.spawnSync(["sh", LINK, "--space", "s1", "tok", "https://example.com/x"], { env: { ...process.env, HC: hc }, stderr: "pipe" });
  const sets = existsSync(join(dir, "sets.jsonl")) ? readFileSync(join(dir, "sets.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  return { code: r.exitCode, err: r.stderr.toString(), sets };
}

describe("herdr-link --space", () => {
  test("a higher v is not written", () => {
    const r = run({ v: 2, spaces: {}, future: 1 });
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("newer");
    expect(r.sets).toEqual([]);
  });
  test("the same v is written, unknown fields kept", () => {
    const r = run({ v: 1, future: { a: 1 }, spaces: { s1: { skip: true, extra: 2 }, s2: { x: 1 } } });
    expect(r.code).toBe(0);
    const v = r.sets[0].value;
    expect(v.future).toEqual({ a: 1 });
    expect(v.spaces.s1).toEqual({ skip: true, extra: 2, links: { tok: "https://example.com/x" } });
    expect(v.spaces.s2).toEqual({ x: 1 });
  });
  test("a lower v is written; a doc without spaces keeps its other fields", () => {
    const r = run({ v: 0, future: 3 });
    expect(r.code).toBe(0);
    expect(r.sets[0].value.future).toBe(3);
    expect(r.sets[0].value.spaces.s1.links.tok).toBe("https://example.com/x");
  });
});
