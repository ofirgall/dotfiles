import { expect, test } from "bun:test";
import { parseForks, lineageOf, linkLabel, isRunning, MAX_FORKS } from "../lineage.js";

const row = (child, parent, at) => `${child}\t${parent}\t${at}\t/c/projects/p/${child}.jsonl\t/c/projects/p/${parent}.jsonl`;

test("parseForks: empty, malformed and repeated rows", () => {
  expect(parseForks("")).toEqual([]);
  expect(parseForks(null)).toEqual([]);
  const rows = parseForks(["junk", row("b", "a", 1), row("b", "x", 2), "c\t", row("c", "a", 3)].join("\n"));
  expect(rows.map((r) => [r.child, r.parent])).toEqual([["b", "a"], ["c", "a"]]);
  expect(rows[0].childPath).toBe("/c/projects/p/b.jsonl");
});

test("lineageOf: a session that is both a fork and a parent", () => {
  const rows = parseForks([row("b", "a", 1), row("c", "b", 2), row("d", "b", 5)].join("\n"));
  const l = lineageOf(rows, "b");
  expect(l.parent).toEqual({ id: "a", transcript: "/c/projects/p/a.jsonl" });
  expect(l.forks.map((f) => f.id)).toEqual(["d", "c"]);
  expect(lineageOf(rows, "z")).toEqual({ parent: null, forks: [], more: 0 });
  expect(lineageOf(rows, null).forks).toEqual([]);
});

test("lineageOf caps the forks listed", () => {
  const rows = parseForks(Array.from({ length: MAX_FORKS + 3 }, (_, i) => row(`f${i}`, "p", i)).join("\n"));
  const l = lineageOf(rows, "p");
  expect(l.forks.length).toBe(MAX_FORKS);
  expect(l.forks[0].id).toBe(`f${MAX_FORKS + 2}`);
  expect(l.more).toBe(3);
});

test("linkLabel: title, else the prompt's start, else a short id", () => {
  expect(linkLabel("abcdef123456", { title: "Auth" })).toBe("Auth");
  expect(linkLabel("abcdef123456", { prompt: "fix   it\nnow" })).toBe("fix it now");
  expect(linkLabel("abcdef123456", { prompt: "x".repeat(60) }).length).toBe(48);
  expect(linkLabel("abcdef123456", null)).toBe("abcdef12");
});

test("isRunning matches the transcript basename", () => {
  const ts = [{ labels: { "claude.transcript": "/c/projects/p/ab.jsonl" } }, { labels: {} }];
  expect(isRunning("ab", ts)).toBe(true);
  expect(isRunning("b", ts)).toBe(false);
});
