import { test, expect } from "bun:test";
import { prsByBranch, prTokens } from "../pr-tokens.js";

test("open prs index by branch, newest number wins, default branches skipped", () => {
  const m = prsByBranch({ repos: {
    "a/x": { open: [{ number: 3, branch: "feat" }, { number: 9, branch: "main" }] },
    "a/y": { open: [{ number: 7, branch: "feat" }, null] },
  } });
  expect([...m.keys()]).toEqual(["feat"]);
  expect(m.get("feat").number).toBe(7);
  expect(prsByBranch(null).size).toBe(0);
});

test("tokens follow the tui order and end with the number", () => {
  const kinds = prTokens({ number: 5, conflict: true, ci: "pass", threads: { human: 1, bot: 3 }, review: "required", url: "u" }).map((t) => t.kind);
  expect(kinds).toEqual(["conflict", "ci", "threads", "bot", "review", "id"]);
  expect(prTokens({ number: 5, ci: "none" }).at(-1).text).toBe("#5");
  expect(prTokens(null)).toEqual([]);
});
