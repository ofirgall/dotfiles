import { describe, expect, test } from "bun:test";
import { buildTree } from "../tree.js";
import { parseCommand, planCommand } from "../commands.js";
import { agent, gitInfo, space } from "./tree-fixtures.js";

describe("parseCommand", () => {
  test("space and agent numbers", () => {
    expect(parseCommand("space-0")).toEqual({ type: "space", n: 0 });
    expect(parseCommand("space-9")).toEqual({ type: "space", n: 9 });
    expect(parseCommand("agent-3")).toEqual({ type: "agent", n: 3 });
    expect(parseCommand("agent-0")).toEqual({ type: "agent", n: 10 });
  });
  test("named commands", () => {
    for (const c of ["next-agent", "prev-agent", "next-entry", "prev-entry", "move-up", "move-down", "move-space-up", "move-space-down", "toggle-skip", "toggle-subagents", "toggle-history"]) {
      expect(parseCommand(c)).toEqual({ type: c });
    }
  });
  test("unknown or malformed", () => {
    for (const c of ["agent-10", "space-10", "space-", "nope", "", "space:1", null, undefined, 3]) expect(parseCommand(c)).toBeNull();
  });
});

const model = (over = {}) => ({
  skip: new Set(),
  tree: buildTree({
    spaces: [space("s1", { active: true }), space("s2"), space("s3")],
    agents: [agent("a", "s1", 1), agent("b", "s1", 2, { focused: true }), agent("c", "s2", 1)],
  }),
  ...over,
});
const run = (cmd, m = model()) => planCommand(parseCommand(cmd), m);

describe("planCommand", () => {
  test("space jump selects the numbered space, respecting skip", () => {
    expect(run("space-2")).toEqual([{ run: ["space.select", { id: "s2" }] }, { reveal: "space:s2" }]);
    expect(run("space-2", model({ skip: new Set(["s2"]) }))[0]).toEqual({ run: ["space.select", { id: "s3" }] });
    expect(run("space-5")).toEqual([]);
  });
  test("agent number focuses the agent showing it", () => {
    expect(run("agent-3")).toEqual([{ run: ["agent.focus", { terminal: "c" }] }, { reveal: "agent:c" }]);
    expect(run("agent-4")).toEqual([]);
  });
  test("next/prev agent follow tree order, wrap and reveal", () => {
    expect(run("next-agent")[0]).toEqual({ run: ["agent.focus", { terminal: "c" }] });
    expect(run("prev-agent")[0]).toEqual({ run: ["agent.focus", { terminal: "a" }] });
    const last = model({ focused: { agent: "c", space: "s2" } });
    expect(run("next-agent", last)).toEqual([{ run: ["agent.focus", { terminal: "a" }] }, { reveal: "agent:a" }]);
  });
  test("next entry from the focused second agent goes to the next space", () => {
    expect(run("next-entry")).toEqual([{ run: ["space.select", { id: "s2" }] }, { reveal: "space:s2" }]);
    expect(run("prev-entry")[0]).toEqual({ run: ["agent.focus", { terminal: "a" }] });
  });
  test("entry stepping from a space without a focused agent", () => {
    const m = model({ focused: { agent: null, space: "s3" } });
    expect(run("next-entry", m)[0]).toEqual({ run: ["space.select", { id: "s1" }] });
    expect(run("prev-entry", m)[0]).toEqual({ run: ["agent.focus", { terminal: "c" }] });
  });
  test("move down moves the focused agent's tab", () => {
    const m = model({ focused: { agent: "a", space: "s1" } });
    expect(run("move-down", m)).toEqual([{ run: ["tab.move", { id: "t-s1-1", index: 2 }] }]);
    expect(run("move-up", m)).toEqual([]);
  });
  test("move-space moves the focused agent's space, not its tab", () => {
    const m = model({ focused: { agent: "a", space: "s1" } });
    expect(run("move-space-down", m)).toEqual([{ run: ["space.move", { id: "s2", index: 1 }] }]);
    expect(run("move-space-up", m)).toEqual([]);
  });
  test("move a space and its worktree group", () => {
    const tree = buildTree({
      spaces: ["m", "w", "z"].map((id) => space(id, { active: id === "m" })),
      git: { m: gitInfo("/r/.git", false), w: gitInfo("/r/.git", true) },
    });
    expect(planCommand({ type: "move-down" }, { tree, skip: new Set() })).toEqual([
      { run: ["space.move", { id: "z", index: 1 }] },
    ]);
  });
  test("toggle-skip targets the current space, even from one of its agents", () => {
    expect(run("toggle-skip")).toEqual([{ toggleSkip: "s1" }]);
    expect(run("toggle-skip", model({ focused: { agent: "c", space: "s2" } }))).toEqual([{ toggleSkip: "s2" }]);
  });
  test("toggle subagents and history use the focused agent", () => {
    expect(run("toggle-subagents")).toEqual([{ toggleSubagents: "b" }]);
    expect(run("toggle-history")).toEqual([{ toggleHistory: "b" }]);
    const none = model({ focused: { agent: null, space: "s3" } });
    expect(run("toggle-subagents", none)).toEqual([]);
  });
  test("bad input plans nothing", () => {
    expect(planCommand(null, model())).toEqual([]);
    expect(planCommand({ type: "move-up" }, null)).toEqual([]);
    expect(planCommand({ type: "bogus" }, model())).toEqual([]);
  });
});
