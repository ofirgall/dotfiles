import { test, expect } from "bun:test";
import { prsByBranch, prTokens, branchAgents } from "../pr-tokens.js";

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

test("a branch with no open pr gets its newest merged one; open wins", () => {
  const m = prsByBranch({ repos: { "a/x": {
    open: [{ number: 4, branch: "both" }],
    merged: [{ number: 2, branch: "done", merged_at: "t" }, { number: 3, branch: "done", merged_at: "t" }, { number: 5, branch: "both", merged_at: "t" }],
  } } });
  expect(m.get("done").number).toBe(3);
  expect(m.get("both").number).toBe(4);
});

test("merged and queued prs carry only their signal and the number", () => {
  const busy = { number: 5, conflict: true, ci: "fail", threads: { human: 1 }, review: "changes", draft: true };
  expect(prTokens({ ...busy, merged_at: "t" }).map((t) => t.kind)).toEqual(["merged", "id"]);
  expect(prTokens({ ...busy, queued: "QUEUED" }).map((t) => t.kind)).toEqual(["queued", "id"]);
  expect(prTokens({ ...busy, queued: "QUEUED" }).at(-1).text).toBe("#5");
});

test("tokens take the pr section's colors: its hex, else its theme default", () => {
  const { prSectionColors, prSectionColor } = require("../pr-tokens.js");
  const root = { children: [{ id: "a" }, { children: [{ content: { mod: "pull-requests", props: { colors: { queued: "#f8921a", id: "bad" } } } }] }] };
  const colors = prSectionColors(root);
  const t = { ansi11: "#aaaaaa", dim: "#555555" };
  const queued = prTokens({ number: 1, queued: "QUEUED" });
  expect(prSectionColor(colors, queued[0].color, t)).toBe("#f8921a");
  expect(prSectionColor(colors, queued[1].color, t)).toBe("#555555");
  expect(prSectionColors({ children: [{ id: "a" }] })).toBe(null);
});

test("an agent row looks up its own branch only when the space shows another", async () => {
  const { agentPrBranch } = await import("../pr-tokens.js");
  const space = { repo: "r", branch: "main" };
  expect(agentPrBranch({ repo: "r", branch: "feat" }, space)).toBe("feat");
  expect(agentPrBranch({ repo: "r", branch: "main" }, space)).toBe(null);
  expect(agentPrBranch({ repo: "other", branch: "main" }, space)).toBe("main");
  expect(agentPrBranch({ repo: "r", branch: "feat" }, null)).toBe("feat");
  expect(agentPrBranch({ repo: "r", branch: "(detached)" }, space)).toBe(null);
  expect(agentPrBranch(null, space)).toBe(null);
});

test("branchAgents groups agents and spaces by branch, leaving out default and detached ones", () => {
  const git = { a1: { branch: "feat" }, a2: { branch: "feat" }, a3: { branch: "main" }, a4: { branch: "(detached)" }, a5: null, s1: { branch: "feat" }, s2: { branch: "other" }, s3: { branch: "master" } };
  const out = branchAgents({
    agents: ["a1", "a2", "a3", "a4", "a5"].map((address) => ({ address })),
    spaces: ["s1", "s2", "s3"].map((id) => ({ id })),
    agentGit: (a) => git[a.address], spaceGit: (s) => git[s.id],
  });
  expect(out).toEqual({ feat: { agents: ["a1", "a2"], spaces: ["s1"] }, other: { agents: [], spaces: ["s2"] } });
  expect(branchAgents({ agentGit: () => null, spaceGit: () => null })).toEqual({});
});
