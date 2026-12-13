import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { birthCommand, parseBirth, chunkCommand, makeReader, takeLines, utf8Length } from "../reader.js";

// Real sh/wc/tail/head against a temp file.
const realExec = async (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  return { code: r.status ?? -1, stdout: r.stdout || "", stderr: r.stderr || "" };
};

describe("utf8Length", () => {
  test("matches TextEncoder", () => {
    const enc = new TextEncoder();
    for (const s of ["", "abc", "héllo", "日本語", "😀 emoji", "a\u{10FFFF}b", "\ud800", "x\udc00y"]) {
      expect(utf8Length(s)).toBe(enc.encode(s).length);
    }
  });
});

describe("chunkCommand", () => {
  test("shape", () => {
    expect(chunkCommand("/a b", 10, 100)).toEqual([
      "sh",
      ["-c", 'wc -c < "$1"; tail -c +"$2" "$1" | head -c "$3"', "sh", "/a b", "11", "100"],
    ]);
  });
});

describe("takeLines", () => {
  test("whole lines only; consumed in bytes", () => {
    expect(takeLines("      42\nab\ncd\npar")).toEqual({ size: 42, lines: ["ab", "cd"], consumed: 6, });
  });
  test("multibyte consumed", () => {
    const t = takeLines("100\né\n");
    expect(t.lines).toEqual(["é"]);
    expect(t.consumed).toBe(3);
  });
  test("no newline yet", () => {
    const t = takeLines("10\nabc");
    expect(t.lines).toEqual([]);
    expect(t.consumed).toBe(0);
  });
  test("empty lines dropped, garbage size", () => {
    expect(takeLines("5\n\nx\n").lines).toEqual(["x"]);
    expect(takeLines("nope\nx\n").size).toBe(-1);
    expect(takeLines("").size).toBe(-1);
  });
});

describe("makeReader (posix, real files)", () => {
  const dir = mkdtempSync(join(tmpdir(), "reader-"));
  const reader = makeReader({ exec: realExec, platform: "darwin", chunkBytes: 16 });

  test("incremental reads with offset bookkeeping", async () => {
    const f = join(dir, "a.jsonl");
    writeFileSync(f, '{"a":1}\n{"b":"é"}\n{"par');
    let r = await reader.read(f, { offset: 0, size: 0 });
    expect(r.lines).toEqual(['{"a":1}', '{"b":"é"}']);
    expect(r.reset).toBe(false);
    expect(r.state.offset).toBe(8 + 11);
    appendFileSync(f, 'tial":2}\n');
    r = await reader.read(f, r.state);
    expect(r.lines).toEqual(['{"partial":2}']);
    const again = await reader.read(f, r.state);
    expect(again.lines).toEqual([]);
    expect(again.state).toEqual(r.state);
  });

  test("reads a large file in chunks", async () => {
    const f = join(dir, "big.jsonl");
    const lines = Array.from({ length: 40 }, (_, i) => JSON.stringify({ i }));
    writeFileSync(f, lines.join("\n") + "\n");
    const r = await reader.read(f, { offset: 0, size: 0 });
    expect(r.lines).toEqual(lines);
  });

  test("shrunk file resets", async () => {
    const f = join(dir, "s.jsonl");
    writeFileSync(f, '{"long":"aaaaaaaaaaaaaaaaaaaa"}\n');
    const r1 = await reader.read(f, { offset: 0, size: 0 });
    writeFileSync(f, '{"x":1}\n');
    const r2 = await reader.read(f, r1.state);
    expect(r2.reset).toBe(true);
    expect(r2.lines).toEqual(['{"x":1}']);
    expect(r2.state.offset).toBe(8);
  });

  test("missing file leaves state alone", async () => {
    const st = { offset: 5, size: 9 };
    const r = await reader.read(join(dir, "nope"), st);
    expect(r.lines).toEqual([]);
    expect(r.state).toEqual(st);
  });

  test("an over-long line does not wedge the reader", async () => {
    const f = join(dir, "long.jsonl");
    writeFileSync(f, "x".repeat(40) + "\n" + "ok\n");
    const r = await reader.read(f, { offset: 0, size: 0 });
    expect(r.lines.at(-1)).toBe("ok");
  });
});

describe("makeReader (windows fallback)", () => {
  test("readFile, offsets, reset and size cap with one notice", async () => {
    let text = "aé\nb\n";
    const notices = [];
    const reader = makeReader({
      exec: async () => { throw new Error("no exec"); },
      readFile: async (p, enc) => { expect(enc).toBe("utf8"); return text; },
      platform: "win32",
      windowsCapBytes: 20,
      onNotice: (m) => notices.push(m),
    });
    let r = await reader.read("C:\\t.jsonl", { offset: 0, size: 0 });
    expect(r.lines).toEqual(["aé", "b"]);
    expect(r.state).toEqual({ offset: 6, size: 6 });
    text += "c\npart";
    r = await reader.read("C:\\t.jsonl", r.state);
    expect(r.lines).toEqual(["c"]);
    text = "z\n";
    r = await reader.read("C:\\t.jsonl", r.state);
    expect(r.reset).toBe(true);
    expect(r.lines).toEqual(["z"]);
    text = "q\n".repeat(30);
    r = await reader.read("C:\\t.jsonl", r.state);
    r = await reader.read("C:\\t.jsonl", r.state);
    expect(r.lines).toEqual([]);
    expect(notices.length).toBe(1);
  });
});

describe("birth time", () => {
  test("command per platform and parsing", () => {
    expect(birthCommand("darwin", "/a")[1][1]).toContain("stat -f %B");
    expect(birthCommand("macos", "/a")[1][1]).toContain("stat -f %B");
    expect(birthCommand("linux", "/a")[1][1]).toContain("stat -c %W");
    expect(birthCommand("win32", "/a")).toBeNull();
    expect(parseBirth("1700000000\n")).toBe(1700000000000);
    expect(parseBirth("0\n")).toBeNull();
    expect(parseBirth("")).toBeNull();
  });
});

describe("makeReader with a sink", () => {
  test("streams each chunk and keeps none, resets on a rewrite", async () => {
    const dir = mkdtempSync(join(tmpdir(), "reader-sink-"));
    const f = join(dir, "t.jsonl");
    writeFileSync(f, "aaaa\nbbbb\ncccc\ndddd\n");
    const reader = makeReader({ exec: realExec, platform: "darwin", chunkBytes: 10 });
    const got = [];
    const sink = { reset: () => got.push("RESET"), lines: (ls) => got.push(ls) };
    let r = await reader.read(f, { offset: 0, size: 0 }, sink);
    expect(r.lines).toEqual([]);
    expect(got).toEqual([["aaaa", "bbbb"], ["cccc", "dddd"]]);
    expect(r.state.offset).toBe(20);
    writeFileSync(f, "eeee\n");
    got.length = 0;
    r = await reader.read(f, r.state, sink);
    expect(got).toEqual(["RESET", ["eeee"]]);
    expect(r.reset).toBe(true);
  });
});

