import { describe, expect, test } from "bun:test";
import { makeChats, REFRESH_MS, previewOf } from "../chats-data.js";
import { LOCAL } from "../chats-model.js";
import { withPin, updater } from "../agent-model/conversations-doc.js";

const FR = { sessions: [{ id: "a", agent: "claude", title: "a", directory: "/w/app", timestamp: "2026-12-17T10:00:00Z", message_count: 2, resume_command: ["claude", "--resume", "a"] }] };

// A fake world: per machine, fr's answer, the forks file and the document with its version.
function world(opts = {}) {
  const calls = [];
  const machines = { [LOCAL]: { up: true, doc: { value: null, version: 0 } }, box: { up: true, doc: { value: null, version: 0 } }, ...opts };
  const exec = async (cmd, args, o = {}) => {
    const on = o.on ?? LOCAL;
    calls.push({ cmd, args, on });
    const m = machines[on];
    if (!m?.up) throw new Error(`${on} is unreachable`);
    if (cmd === "/bin/fr" && args.includes("--snippet")) return { code: 0, stdout: JSON.stringify({ sessions: [{ id: args[args.length - 1].slice(3), snippet: "» first question\n\n  first answer\n\n» second question\n\n  second answer\n\n  more of it" }] }) };
    if (cmd === "/bin/fr") return args[0] === "--no-refresh" || args.includes("--json") ? { code: 0, stdout: JSON.stringify(FR) } : { code: 0, stdout: "" };
    if (cmd === "sh" && args[1].includes("claude-forks")) return { code: 0, stdout: "a1\tb1\t/t.jsonl\t1\n" };
    if (cmd === "sh") {
      const req = JSON.parse(args[3]);
      if (req.method === "doc.get") return { code: 0, stdout: JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { value: m.doc.value, version: m.doc.version } }) };
      if (req.method === "doc.set") {
        if (req.params.version !== m.doc.version) return { code: 0, stdout: JSON.stringify({ jsonrpc: "2.0", id: req.id, error: { message: "stale", data: { kind: "conflict" } } }) };
        m.doc = { value: req.params.value, version: m.doc.version + 1 };
        return { code: 0, stdout: JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { version: m.doc.version } }) };
      }
    }
    return { code: 1, stdout: "", stderr: "?" };
  };
  const tools = { get: async () => ({ state: "available", path: "/bin/fr" }), invalidate() {} };
  const mem = new Map();
  const store = { get: (k) => mem.get(k) ?? null, set: (k, v) => mem.set(k, JSON.parse(JSON.stringify(v))) };
  let t = 1_000_000;
  const chats = makeChats({ exec, tools, store, now: () => t, warn: () => {} });
  return { chats, calls, machines, store, mem, tick: (ms) => { t += ms; } };
}

describe("fetching inputs", () => {
  test("a refresh asks fr to scan, lists the recent window, reads lineage and the document", async () => {
    const w = world();
    expect(await w.chats.refresh(LOCAL)).toBe(true);
    const fr = w.calls.filter((c) => c.cmd === "/bin/fr").map((c) => c.args);
    expect(fr).toHaveLength(2);
    expect(fr[1].join(" ")).toContain("date:<14d");
    const i = w.chats.inputs(LOCAL);
    expect(i.sessions.map((s) => s.id)).toEqual(["a"]);
    expect(i.lineage).toHaveLength(1);
    expect(i.doc).toBeNull();
    expect(w.chats.failed(LOCAL)).toBe(false);
  });

  test("at most once a minute per machine", async () => {
    const w = world();
    await w.chats.refresh(LOCAL);
    const n = w.calls.length;
    expect(w.chats.due(LOCAL)).toBe(false);
    expect(await w.chats.refresh(LOCAL)).toBe(false);
    expect(w.calls.length).toBe(n);
    w.tick(REFRESH_MS);
    expect(w.chats.due(LOCAL)).toBe(true);
  });

  test("a remote machine is asked through exec({on})", async () => {
    const w = world();
    await w.chats.refresh("box");
    expect(w.calls.every((c) => c.on === "box")).toBe(true);
  });

  test("Show more widens the window and a refetch follows at once", async () => {
    const w = world();
    await w.chats.refresh(LOCAL);
    expect(w.chats.widen()).toBe(true);
    expect(w.chats.days).toBe(28);
    expect(w.chats.due(LOCAL)).toBe(true);
    w.calls.length = 0;
    await w.chats.refresh(LOCAL);
    expect(w.calls.find((c) => c.args.join(" ").includes("date:<28d"))).toBeTruthy();
  });

  test("scenario: a machine that goes away keeps its last list for the greyed cards", async () => {
    const w = world();
    await w.chats.refresh("box");
    w.machines.box.up = false;
    w.tick(REFRESH_MS);
    await w.chats.refresh("box");
    expect(w.chats.failed("box")).toBe(true);
    expect(w.chats.inputs("box").sessions.map((s) => s.id)).toEqual(["a"]);
  });

  test("a restart starts from the cache of an unreachable machine", async () => {
    const w = world();
    await w.chats.refresh("box");
    const again = makeChats({ exec: async () => { throw new Error("away"); }, tools: { get: async () => ({ state: "available", path: "/bin/fr" }), invalidate() {} }, store: w.store, now: () => 5 });
    expect(again.inputs("box")).toMatchObject({ loaded: true });
    expect(again.inputs("box").sessions).toHaveLength(1);
    expect(again.inputs("other").loaded).toBe(false);
  });
});

describe("the document", () => {
  test("a write is compare-and-set on that machine's core and shows in inputs at once", async () => {
    const w = world();
    await w.chats.refresh("box");
    const next = await w.chats.update("box", updater((v) => withPin(v, "claude:a", 5), 9));
    expect(next.chats["claude:a"].pinned).toBe(5);
    expect(w.machines.box.doc.version).toBe(1);
    expect(w.machines[LOCAL].doc.version).toBe(0); // the other machine's document did not change
    expect(w.chats.inputs("box").doc.chats["claude:a"].pinned).toBe(5);
  });

  test("a newer schema is shown but not written", async () => {
    const w = world();
    w.machines[LOCAL].doc = { value: { v: 2, chats: {} }, version: 3 };
    await w.chats.refresh(LOCAL);
    expect(w.chats.inputs(LOCAL).doc.v).toBe(2);
    await w.chats.update(LOCAL, updater((v) => withPin(v, "claude:a", 5), 9));
    expect(w.machines[LOCAL].doc.version).toBe(3);
  });
});

describe("the preview of a closed chat", () => {
  test("previewOf takes the last prompt and the last reply of fr's snippet", () => {
    expect(previewOf("» first question\n\n  first answer\n\n» second question\n\n  second answer")).toEqual({ prompt: "second question", reply: "second answer" });
    expect(previewOf("  only an answer")).toEqual({ prompt: null, reply: "only an answer" });
    expect(previewOf("")).toEqual({ prompt: null, reply: null });
    expect(previewOf("» " + "x".repeat(900), 400).prompt).toHaveLength(400);
  });

  test("fetched once on that machine through exec({on}) and cached per session", async () => {
    const w = world();
    expect(w.chats.preview("box", "s1")).toBeNull();
    expect(await w.chats.loadPreview("box", "s1")).toBe(true);
    const fr = w.calls.filter((c) => c.args.includes("--snippet"));
    expect(fr).toHaveLength(1);
    expect(fr[0]).toMatchObject({ on: "box" });
    expect(fr[0].args.join(" ")).toContain("id:s1");
    expect(w.chats.preview("box", "s1")).toEqual({ prompt: "second question", reply: "more of it" });
    expect(await w.chats.loadPreview("box", "s1")).toBe(false); // cached: no second call
    expect(w.calls.filter((c) => c.args.includes("--snippet"))).toHaveLength(1);
    await w.chats.loadPreview("box", "s2");
    expect(w.chats.preview("box", "s1")).not.toBeNull();
    expect(w.chats.preview(LOCAL, "s1")).toBeNull(); // per machine
  });

  test("a failure caches nothing, so the next open asks again", async () => {
    const w = world({ box: { up: false, doc: { value: null, version: 0 } } });
    expect(await w.chats.loadPreview("box", "s1")).toBe(false);
    expect(w.chats.preview("box", "s1")).toBeNull();
    w.machines.box.up = true;
    expect(await w.chats.loadPreview("box", "s1")).toBe(true);
  });
});
