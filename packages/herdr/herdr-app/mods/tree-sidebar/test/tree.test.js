import { describe, expect, test } from "bun:test";
import { buildTree, flattenRows } from "../tree.js";
import { agent, gitInfo, space } from "./tree-fixtures.js";

const keys = (rows) => rows.map((r) => r.key);

describe("buildTree", () => {
  test("space with two agents: tab 1 agent first", () => {
    const spaces = [space("s1")];
    const agents = [agent("b", "s1", 2), agent("a", "s1", 1)];
    const t = buildTree({ spaces, agents });
    expect(t[0].agents.map((a) => a.address)).toEqual(["a", "b"]);
    expect(keys(flattenRows(t))).toEqual(["space:s1", "agent:a", "agent:b"]);
  });

  test("agents in one tab keep agents() order", () => {
    const t = buildTree({ spaces: [space("s1")], agents: [agent("x", "s1", 1), agent("y", "s1", 1)] });
    expect(t[0].agents.map((a) => a.address)).toEqual(["x", "y"]);
  });

  test("space without agents renders only its row", () => {
    const t = buildTree({ spaces: [space("s1"), space("s2")], agents: [agent("a", "s2", 1)] });
    expect(keys(flattenRows(t))).toEqual(["space:s1", "space:s2", "agent:a"]);
    expect(t[0].status).toBeNull();
  });

  test("status is the most urgent: blocked > working > done > idle", () => {
    const t = buildTree({ spaces: [space("s1")], agents: [agent("a", "s1", 1, { status: "done" }), agent("b", "s1", 2, { status: "working" }), agent("c", "s1", 3, { status: "idle" })] });
    expect(t[0].status).toBe("working");
  });

  test("mode off hides agents, collapsed starts closed, overrides win", () => {
    const base = { spaces: [space("s1"), space("s2")], agents: [agent("a", "s1", 1), agent("b", "s2", 1)] };
    expect(keys(flattenRows(buildTree({ ...base, mode: "off" })))).toEqual(["space:s1", "space:s2"]);
    expect(keys(flattenRows(buildTree({ ...base, mode: "collapsed" })))).toEqual(["space:s1", "space:s2"]);
    const t = buildTree({ ...base, mode: "collapsed", expandedOverrides: { s2: true } });
    expect(keys(flattenRows(t))).toEqual(["space:s1", "space:s2", "agent:b"]);
    const e = buildTree({ ...base, mode: "expanded", expandedOverrides: new Map([["s1", false]]) });
    expect(keys(flattenRows(e))).toEqual(["space:s1", "space:s2", "agent:b"]);
  });

  test("kept hc sub-agents are skipped unless pinned", () => {
    const agents = [agent("main", "s1", 1), agent("kid", "s1", 2), agent("pinned", "s1", 3, { pinned: true })];
    const terminals = [
      { address: "main", parent: null, labels: { "claude.transcript": "/t/a.jsonl" } },
      { address: "kid", parent: "main", labels: {} },
      { address: "pinned", parent: "main", labels: {} },
    ];
    const t = buildTree({ spaces: [space("s1")], agents, terminals });
    expect(t[0].agents.map((a) => a.address)).toEqual(["main", "pinned"]);
    expect(t[0].agents[0].transcript).toBe("/t/a.jsonl");
    expect(t[0].agents[1].transcript).toBeNull();
  });

  describe("worktree grouping", () => {
    const spaces = [space("herdr"), space("other"), space("herdr-gui"), space("herdr-x")];
    const git = {
      herdr: gitInfo("/r/herdr/.git", false),
      other: gitInfo("/r/other/.git", false),
      "herdr-gui": gitInfo("/r/herdr/.git", true),
      "herdr-x": gitInfo("/r/herdr/.git", true),
    };
    test("worktrees nest under their main space", () => {
      const t = buildTree({ spaces, git });
      expect(t.map((s) => [s.id, s.depth, s.lastInGroup])).toEqual([
        ["herdr", 0, false], ["herdr-gui", 1, false], ["herdr-x", 1, true], ["other", 0, true],
      ]);
      expect(t.map((s) => s.position)).toEqual([1, 3, 4, 2]);
    });
    test("compact off leaves space order", () => {
      expect(buildTree({ spaces, git, compact: false }).map((s) => s.id)).toEqual(["herdr", "other", "herdr-gui", "herdr-x"]);
    });
    test("worktree with no main space stays top level", () => {
      const t = buildTree({ spaces: [space("a"), space("b")], git: { a: gitInfo("/r/x/.git", true), b: gitInfo("/r/y/.git", true) } });
      expect(t.every((s) => s.depth === 0)).toBe(true);
    });
    test("non-repo spaces (null git) stay put", () => {
      const t = buildTree({ spaces: [space("a"), space("b")], git: { a: null } });
      expect(t.map((s) => s.id)).toEqual(["a", "b"]);
    });
    test("worktrees go under the first main of a repo", () => {
      const sp = [space("m1"), space("w"), space("m2")];
      const g = { m1: gitInfo("/r/.git", false), m2: gitInfo("/r/.git", false), w: gitInfo("/r/.git", true) };
      expect(buildTree({ spaces: sp, git: g }).map((s) => s.id)).toEqual(["m1", "w", "m2"]);
    });
  });
});

describe("flattenRows connectors", () => {
  const two = () => buildTree({ spaces: [space("s1")], agents: [agent("a", "s1", 1), agent("b", "s1", 2)] });
  test("default glyphs: branch then last, 2 wide", () => {
    const r = flattenRows(two());
    expect(r[1].connector.prefix).toBe("├─");
    expect(r[2].connector.prefix).toBe("└─");
    expect(r[0].connector.glyph).toBeNull();
  });
  test("custom last connector padded to the width", () => {
    const r = flattenRows(two(), { tree_agents: { last: "\\" }, connector_width: 3 });
    expect(r[2].connector.prefix).toBe("\\  ");
    expect(r[1].connector.prefix).toBe("├─ ");
  });
  test("worktree rows and rails", () => {
    const spaces = [space("m"), space("w1"), space("w2")];
    const git = { m: gitInfo("/r/.git", false), w1: gitInfo("/r/.git", true), w2: gitInfo("/r/.git", true) };
    const agents = [agent("am", "m", 1), agent("a1", "w1", 1), agent("a2", "w2", 1)];
    const r = flattenRows(buildTree({ spaces, agents, git }));
    expect(keys(r)).toEqual(["space:m", "agent:am", "space:w1", "agent:a1", "space:w2", "agent:a2"]);
    // main's last agent stays a branch while worktrees follow
    expect(r[1].connector.prefix).toBe("├─");
    expect(r[2].connector.prefix).toBe("├─");
    // agent under a non-last worktree continues the group rail
    expect(r[3].connector.rails).toEqual([true]);
    expect(r[3].connector.prefix).toBe("│ └─");
    expect(r[4].connector.prefix).toBe("└─");
    expect(r[5].connector.rails).toEqual([false]);
    expect(r[5].connector.prefix).toBe("  └─");
  });
});

describe("flattenRows gaps", () => {
  const gap = (rows) => rows.map((r) => (r.kind === "gap" ? "_" : r.key));
  const spaces = [space("a"), space("b"), space("c")];
  test("row_gap between spaces, none after the last", () => {
    const t = buildTree({ spaces, agents: [agent("x", "a", 1)] });
    expect(gap(flattenRows(t, { row_gap: 1 }))).toEqual(["space:a", "agent:x", "_", "space:b", "_", "space:c"]);
  });
  test("gap only after spaces that show agents", () => {
    const t = buildTree({ spaces, agents: [agent("x", "a", 1)] });
    expect(gap(flattenRows(t, { row_gap: 1, row_gap_after_agents_only: true }))).toEqual(["space:a", "agent:x", "_", "space:b", "space:c"]);
  });
  test("collapsed spaces draw no agents, so no gap after-agents-only", () => {
    const t = buildTree({ spaces, agents: [agent("x", "a", 1)], mode: "collapsed" });
    expect(gap(flattenRows(t, { row_gap: 1, row_gap_after_agents_only: true }))).toEqual(["space:a", "space:b", "space:c"]);
  });
  const wt = () => buildTree({
    spaces: [space("m"), space("w"), space("z")],
    git: { m: gitInfo("/r/.git", false), w: gitInfo("/r/.git", true) },
  });
  test("subspace_row_gap before a worktree, row_gap otherwise", () => {
    expect(gap(flattenRows(wt(), { row_gap: 2, subspace_row_gap: 1 }))).toEqual(["space:m", "_", "space:w", "_", "_", "space:z"]);
  });
  test("group_gap after a worktree group", () => {
    expect(gap(flattenRows(wt(), { row_gap: 2, subspace_row_gap: 1, group_gap: 1 }))).toEqual(["space:m", "_", "space:w", "_", "space:z"]);
  });
  test("a group still closes with a gap under after_agents_only", () => {
    expect(gap(flattenRows(wt(), { row_gap: 1, subspace_row_gap: 1, row_gap_after_agents_only: true }))).toEqual(["space:m", "space:w", "_", "space:z"]);
  });
});

describe("flattenRows focus highlight", () => {
  const t = () => buildTree({
    spaces: [space("s1", { active: true })],
    agents: [agent("a", "s1", 1, { focused: true }), agent("b", "s1", 2)],
  });
  test("focused agent row is highlighted, not its space", () => {
    const r = flattenRows(t());
    expect(r.map((x) => x.focused)).toEqual([false, true, false]);
  });
  test("active space with no shown focused agent is highlighted", () => {
    const r = flattenRows(buildTree({ spaces: [space("s1", { active: true })], agents: [agent("a", "s1", 1, { focused: true })], mode: "collapsed" }));
    expect(r[0].focused).toBe(true);
  });
  test("highlight starts: row, at connector, after connector", () => {
    expect(flattenRows(t())[1].highlightCol).toBe(0);
    const c = flattenRows(t(), { highlight_from: "connector" });
    expect(c[1].highlightCol).toBe(0);
    expect(c[1].highlightFrom).toBe("connector");
    const spaces = [space("m"), space("w")];
    const git = { m: gitInfo("/r/.git", false), w: gitInfo("/r/.git", true) };
    const tree = buildTree({ spaces, agents: [agent("a", "w", 1, { focused: true })], git });
    const conn = flattenRows(tree, { highlight_from: "connector" });
    expect(conn[2].highlightCol).toBe(2); // after the group's rail column
    expect(flattenRows(tree, { highlight_from: "after_connector" })[2].highlightCol).toBe(4);
    expect(flattenRows(tree, { highlight_from: "row" })[2].highlightCol).toBe(0);
  });
  test("invalid highlight_from falls back to row", () => {
    expect(flattenRows(t(), { highlight_from: "bogus" })[1].highlightFrom).toBe("row");
  });
});

test("codediff reviews join their space's agents as numbered rows", async () => {
  const { agentNumbers } = await import("../numbering.js");
  const tree = buildTree({
    spaces: [{ id: "s1", name: "one" }],
    agents: [{ address: "a1", space: "s1", tab_index: 1, status: "idle" }, { address: "a3", space: "s1", tab_index: 3, status: "idle" }],
    terminals: [{ address: "n2", labels: { "codediff.left": "1", "codediff.total": "2" } }],
    reviews: new Map([["s1", [
      { terminal: "n2", pane: "p2", name: "nvim", tabIndex: 2, left: 1, total: 2, focused: false },
      { terminal: "a3", pane: "p3", name: "x", tabIndex: 3, left: 0, total: 1, focused: false },
    ]]]),
    compact: false,
  });
  const rows = tree[0].agents;
  expect(rows.map((a) => [a.address, Boolean(a.review)])).toEqual([["a1", false], ["n2", true], ["a3", false]]);
  expect(rows[1].paneName).toBe("nvim");
  expect(agentNumbers(tree).get("n2")).toBe(2);
  expect(tree[0].status).toBe("idle");
});

describe("nested worktree spaces", () => {
  const R = "/r/.git";
  test("a space with a parent hangs under it, one level below its repo's worktrees", () => {
    const spaces = [space("idp"), space("main"), space("scale"), space("other")];
    const git = { main: gitInfo(R, false), scale: gitInfo(R, true), idp: gitInfo(R, true), other: gitInfo(R, true) };
    const t = buildTree({ spaces, git, parents: { idp: "scale" } });
    expect(t.map((n) => [n.id, n.depth, n.lastInGroup])).toEqual([["main", 0, false], ["scale", 1, false], ["idp", 2, true], ["other", 1, true]]);
    expect(keys(flattenRows(t))).toEqual(["space:main", "space:scale", "space:idp", "space:other"]);
  });

  test("a parent that is gone or a loop falls back to the repo", () => {
    const spaces = [space("main"), space("a"), space("b")];
    const git = { main: gitInfo(R, false), a: gitInfo(R, true), b: gitInfo(R, true) };
    expect(buildTree({ spaces, git, parents: { a: "gone" } }).map((n) => n.depth)).toEqual([0, 1, 1]);
    const loop = buildTree({ spaces, git, parents: { a: "b", b: "a" } });
    expect(loop.map((n) => n.id).sort()).toEqual(["a", "b", "main"]);
  });

  test("a linked worktree dragged out of its repo's group stays at the top", () => {
    const spaces = [space("main"), space("a"), space("b")];
    const git = { main: gitInfo(R, false), a: gitInfo(R, true), b: gitInfo(R, true) };
    expect(buildTree({ spaces, git, parents: { a: false } }).map((n) => [n.id, n.depth])).toEqual([["main", 0], ["b", 1], ["a", 0]]);
  });
});
