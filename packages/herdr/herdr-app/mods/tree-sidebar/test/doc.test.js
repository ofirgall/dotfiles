import { describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeDoc } from "../doc.js";

function fakeExec(handler) {
  const calls = [];
  const exec = async (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    return handler(JSON.parse(args[3] === undefined ? "null" : args[3] || "null"), args, calls.length);
  };
  return { exec, calls };
}
const reply = (id, result) => ({ code: 0, stdout: JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n", stderr: "" });
const errReply = (id, kind) => ({
  code: 0,
  stdout: JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32000, message: "m", data: { kind, hint: "" } } }) + "\n",
  stderr: "",
});

describe("doc.js", () => {
  test("get sends doc.get through hc connect and parses the reply", async () => {
    const { exec, calls } = fakeExec((req) => reply(req.id, { value: { a: 1 }, version: 4 }));
    const doc = makeDoc({ exec });
    expect(await doc.get("ofir.x")).toEqual({ value: { a: 1 }, version: 4 });
    expect(calls[0].cmd).toBe("sh");
    expect(calls[0].args[1]).toContain("hc connect");
    expect(JSON.parse(calls[0].args[3])).toMatchObject({ jsonrpc: "2.0", method: "doc.get", params: { name: "ofir.x" } });
  });

  test("get of a never-written doc", async () => {
    const { exec } = fakeExec((req) => reply(req.id, { value: null, version: 0 }));
    expect(await makeDoc({ exec }).get("n")).toEqual({ value: null, version: 0 });
  });

  test("set throws with kind on conflict", async () => {
    const { exec } = fakeExec((req) => errReply(req.id, "conflict"));
    const err = await makeDoc({ exec }).set("n", { a: 1 }, 3).catch((e) => e);
    expect(err.kind).toBe("conflict");
  });

  test("set passes version and value", async () => {
    const { exec, calls } = fakeExec((req) => reply(req.id, { version: 8 }));
    expect(await makeDoc({ exec }).set("n", [1], 7)).toEqual({ version: 8 });
    expect(JSON.parse(calls[0].args[3]).params).toEqual({ name: "n", value: [1], version: 7 });
  });

  test("update retries on conflict with a fresh read", async () => {
    let version = 1;
    let value = { n: 1 };
    let raced = false;
    const { exec } = fakeExec((req) => {
      if (req.method === "doc.get") return reply(req.id, { value, version });
      if (!raced) {
        raced = true;
        value = { n: 10 }; // someone else wrote first
        version = 2;
        return errReply(req.id, "conflict");
      }
      expect(req.params.version).toBe(version);
      value = req.params.value;
      version += 1;
      return reply(req.id, { version });
    });
    const out = await makeDoc({ exec }).update("n", (v) => ({ n: v.n + 1 }));
    expect(out).toEqual({ n: 11 });
    expect(value).toEqual({ n: 11 });
  });

  test("update gives up after tries and rethrows the conflict", async () => {
    const { exec, calls } = fakeExec((req) => (req.method === "doc.get" ? reply(req.id, { value: null, version: 0 }) : errReply(req.id, "conflict")));
    const err = await makeDoc({ exec }).update("n", () => ({}), 2).catch((e) => e);
    expect(err.kind).toBe("conflict");
    expect(calls.length).toBe(4);
  });

  test("update does not retry other errors, and undefined skips the write", async () => {
    const { exec, calls } = fakeExec((req) => (req.method === "doc.get" ? reply(req.id, { value: 1, version: 1 }) : errReply(req.id, "invalid_params")));
    const doc = makeDoc({ exec });
    expect((await doc.update("n", () => 2).catch((e) => e)).kind).toBe("invalid_params");
    expect(calls.length).toBe(2);
    expect(await doc.update("n", () => undefined)).toBe(1);
    expect(calls.length).toBe(3);
  });

  test("no reply is an unavailable error", async () => {
    const exec = async () => ({ code: 1, stdout: "", stderr: "boom" });
    expect((await makeDoc({ exec }).get("n").catch((e) => e)).kind).toBe("unavailable");
  });

  test("follow parses the first event, null on timeout", async () => {
    const ev = { jsonrpc: "2.0", method: "event", params: { seq: 3, type: "doc", data: { name: "n", version: 5 } } };
    const doc = makeDoc({ exec: async (c, a) => ({ code: 0, stdout: JSON.stringify(ev) + "\n", stderr: "" }) });
    expect(await doc.follow("n")).toEqual({ version: 5 });
    const killed = makeDoc({ exec: async () => ({ code: -1, stdout: "", stderr: "" }) });
    expect(await killed.follow("n")).toBeNull();
    const boom = makeDoc({ exec: async () => { throw new Error("x"); } });
    expect(await boom.follow("n")).toBeNull();
  });
});

// Real dev core. Run with DOC_IT=1 (HC_SESSION=herdr-dev, dev-bin hc).
describe.skipIf(process.env.DOC_IT !== "1")("doc.js against the dev core", () => {
  const bin = mkdtempSync(join(tmpdir(), "hc-bin-"));
  symlinkSync("/Users/ofirg/workspace/personal/herdr-core/.local/dev-bin/herdr-core", join(bin, "hc"));
  const env = { ...process.env, PATH: bin + ":" + process.env.PATH, HC_SESSION: "herdr-dev" };
  delete env.HC_SOCKET;
  delete env.HC_TERMINAL_ID;
  const exec = (cmd, args, opts) =>
    new Promise((resolve) => {
      const p = spawn(cmd, args, { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
      let stdout = "";
      let stderr = "";
      p.stdout.on("data", (d) => (stdout += d));
      p.stderr.on("data", (d) => (stderr += d));
      const t = setTimeout(() => { try { process.kill(-p.pid, "SIGKILL"); } catch (_) {} }, opts?.timeout ?? 30000);
      p.on("close", (code) => { clearTimeout(t); resolve({ code: code ?? -1, stdout, stderr }); });
    });
  const NAME = "ofir.test";

  test("set, get, conflict, update, follow, delete", async () => {
    const doc = makeDoc({ exec });
    const start = await doc.get(NAME);
    const a = await doc.set(NAME, { v: 1 }, start.version);
    expect(a.version).toBe(start.version + 1);
    expect(await doc.get(NAME)).toEqual({ value: { v: 1 }, version: a.version });
    const err = await doc.set(NAME, { v: 2 }, start.version).catch((e) => e);
    expect(err.kind).toBe("conflict");

    const following = doc.follow(NAME);
    await new Promise((r) => setTimeout(r, 1500));
    const val = await doc.update(NAME, (v) => ({ v: v.v + 1 }));
    expect(val).toEqual({ v: 2 });
    const ev = await following;
    expect(ev).toEqual({ version: a.version + 1 });

    const cur = await doc.get(NAME);
    await doc.set(NAME, null, cur.version); // null deletes
    expect((await doc.get(NAME)).value).toBeNull();
  }, 30000);
});
