import { describe, expect, test } from "bun:test";
import { buildTree } from "../tree.js";
import { parseCommand, planCommand } from "../commands.js";
import { withGroupHeaders } from "../agent-model/space-meta.js";
import { agent, gitInfo, space } from "./tree-fixtures.js";

describe("parseCommand", () => {
  test("space and agent numbers", () => {
    expect(parseCommand("space-0")).toEqual({ type: "space", n: 0 });
    expect(parseCommand("space-9")).toEqual({ type: "space", n: 9 });
    expect(parseCommand("agent-3")).toEqual({ type: "agent", n: 3 });
    expect(parseCommand("agent-0")).toEqual({ type: "agent", n: 10 });
  });
  test("named commands", () => {
    for (const c of ["next-agent", "prev-agent", "next-entry", "prev-entry", "move-up", "move-down", "move-space-up", "move-space-down", "toggle-skip", "toggle-subagents", "toggle-history", "new-group", "move-space-to-group", "toggle-group-collapse", "toggle-group-minimize"]) {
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
  test("a group's number peeks the group; spaces still select", () => {
    const tree = buildTree({ spaces: ["a", "b", "c"].map((id) => space(id)) });
    const meta = { v: 1, groups: [{ id: "g", name: "G", machine: null }], spaces: { b: { group: "g" }, c: { group: "g" } } };
    const jumpTree = withGroupHeaders(tree, meta, { collapsed: new Set(["g"]) });
    const skip = new Set(["b", "c"]);
    // Ungrouped "a" comes after the collapsed group G (which holds slot 1).
    expect(planCommand({ type: "space", n: 1 }, { tree, skip, jumpTree })).toEqual([{ peekGroup: "g" }]);
    expect(planCommand({ type: "space", n: 2 }, { tree, skip, jumpTree })).toEqual([{ run: ["space.select", { id: "a" }] }, { reveal: "space:a" }]);
  });
  describe("group commands", () => {
    const meta = { v: 1, groups: [{ id: "g", name: "G", machine: null }], spaces: { s1: { group: "g" }, s2: { parent: "s1" } } };
    const m = (over = {}) => model({ meta, ...over });
    test("they act on the focused space's group (an agent's space counts)", () => {
      // The default model focuses agent b, in s1 (group g).
      expect(run("toggle-group-collapse", m())).toEqual([{ toggleGroupCollapse: "g" }]);
      expect(run("toggle-group-minimize", m())).toEqual([{ toggleGroupMinimize: "g" }]);
      expect(run("move-space-to-group", m())).toEqual([{ moveSpaceToGroup: "s1" }]);
      expect(run("new-group", m())).toEqual([{ newGroup: null }]);
    });
    test("a worktree space reads its root's group", () => {
      const tree = buildTree({ spaces: [space("s1"), space("s2", { active: true })], agents: [], parents: { s2: "s1" } });
      expect(planCommand({ type: "toggle-group-collapse" }, { tree, skip: new Set(), meta })).toEqual([{ toggleGroupCollapse: "g" }]);
    });
    test("toggles do nothing in Ungrouped; the others still apply", () => {
      const none = m({ focused: { agent: null, space: "s3" } });
      expect(run("toggle-group-collapse", none)).toEqual([]);
      expect(run("toggle-group-minimize", none)).toEqual([]);
      expect(run("move-space-to-group", none)).toEqual([{ moveSpaceToGroup: "s3" }]);
      expect(run("new-group", none)).toEqual([{ newGroup: null }]);
    });
    test("new-group names the focused space's machine", () => {
      const tree = buildTree({ spaces: [space("r1", { machine: "vps", active: true })], agents: [] });
      expect(planCommand({ type: "new-group" }, { tree, skip: new Set(), meta })).toEqual([{ newGroup: "vps" }]);
    });
    test("no meta means no group", () => {
      expect(run("toggle-group-collapse", model())).toEqual([]);
    });
  });
});
