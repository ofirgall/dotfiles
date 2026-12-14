import { describe, expect, test } from "bun:test";
import { planWorktreeMoves, programFolder, parentsOf, foldersOf, withWorktreeSpace, withNesting, dropNesting, moveKey, newTabPlan, newTabFolder } from "../worktree-spaces.js";
import { agent, space } from "./tree-fixtures.js";

const REPO = "/w/drift/.git";
const git = (top) => ({ repo: JSON.stringify([null, REPO]), top, linked: true });
const tabOf = (spaceId, n, o = {}) => ({ id: `t-${spaceId}-${n}`, index: n, name: String(n), named: false, active: false, ...o });
const pane = (terminal, tab) => ({ pane: `p-${terminal}`, terminal, tab, cwd: "/w/scale" });

// scale-issues (a worktree of drift) with two tabs: a Claude that went to shared-idp-chrome
// beside its editor, and one still at home.
function world(o = {}) {
  const spaces = [space("drift"), space("scale", { tabs: [tabOf("scale", 1, { name: "Shared chrome IdP", named: true }), tabOf("scale", 2)] })];
  const agents = [agent("t12t", "scale", 1), agent("t16s", "scale", 2)];
  const panes = [pane("t112", "t-scale-1"), pane("t12t", "t-scale-1"), pane("t16s", "t-scale-2")];
  const own = { t12t: "/w/.ez/shared-idp-chrome", t16s: "/w/.ez/scale", ...o.own };
  const tops = { drift: { repo: JSON.stringify([null, REPO]), top: "/w/drift", linked: false }, scale: git("/w/.ez/scale"), ...o.tops };
  return {
    spaces: o.spaces ?? spaces, panes: o.panes ?? panes, agents: o.agents ?? agents, done: o.done,
    agentGit: (a) => (own[a.address] ? git(own[a.address]) : null),
    spaceGit: (s) => tops[s.id] ?? null,
  };
}

describe("planWorktreeMoves", () => {
  test("an agent in another worktree of the repo moves its whole tab to a new space under its own", () => {
    expect(planWorktreeMoves(world())).toEqual([{
      key: moveKey("t12t", "/w/.ez/shared-idp-chrome"), address: "t12t", from: "scale", tab: "t-scale-1",
      tabName: "Shared chrome IdP", terminals: ["t112", "t12t"], top: "/w/.ez/shared-idp-chrome", name: "shared-idp-chrome", into: null, parent: "scale",
    }]);
  });

  test("a space already open on that worktree takes the tab", () => {
    const w = world({ tops: { idp: git("/w/.ez/shared-idp-chrome") } });
    w.spaces = [...w.spaces, space("idp")];
    expect(planWorktreeMoves(w)[0].into).toBe("idp");
  });

  test("tried once", () => {
    expect(planWorktreeMoves(world({ done: new Set([moveKey("t12t", "/w/.ez/shared-idp-chrome")]) }))).toEqual([]);
  });

  test("stays: same checkout, unknown folder, another repo, another machine", () => {
    expect(planWorktreeMoves(world({ own: { t12t: "/w/.ez/scale" } }))).toEqual([]);
    expect(planWorktreeMoves(world({ own: { t12t: null } }))).toEqual([]);
    const other = world();
    other.agentGit = (a) => (a.address === "t12t" ? { repo: JSON.stringify([null, "/w/other/.git"]), top: "/w/other" } : null);
    expect(planWorktreeMoves(other)).toEqual([]);
    // The menu's detection (anyRepo) takes it: to a new top-level space for that checkout.
    expect(planWorktreeMoves({ ...other, anyRepo: true })).toMatchObject([{ tab: "t-scale-1", top: "/w/other", name: "other", into: null, parent: null }]);
    const remote = world();
    remote.spaces = remote.spaces.map((s) => ({ ...s, machine: "vps" }));
    expect(planWorktreeMoves(remote)).toEqual([]);
  });

  test("a tab whose agents work in two checkouts stays", () => {
    const w = world({ agents: [agent("t12t", "scale", 1), agent("t13", "scale", 1)], own: { t13: "/w/.ez/scale" } });
    expect(planWorktreeMoves(w)).toEqual([]);
  });
});

describe("meta", () => {
  test("withWorktreeSpace keeps the other entries; parentsOf/foldersOf read it back", () => {
    const v = withWorktreeSpace({ v: 1, spaces: { a: { skip: true } } }, "n", "scale", "/w/x");
    expect(v.spaces).toEqual({ a: { skip: true }, n: { parent: "scale", folder: "/w/x" } });
    expect(parentsOf(v)).toEqual({ n: "scale" });
    expect(foldersOf(v)).toEqual({ n: "/w/x" });
    expect(withWorktreeSpace(null, "n", "p", "/f")).toEqual({ v: 1, spaces: { n: { parent: "p", folder: "/f" } } });
    expect(parentsOf(null)).toEqual({});
  });
});

describe("dragging spaces into and out of nestings", () => {
  // main > [a > [a2], b]; other > [c]; lone
  const nodes = [
    { id: "main", depth: 0, parent: null }, { id: "a", depth: 1, parent: "main" }, { id: "a2", depth: 2, parent: "a" },
    { id: "b", depth: 1, parent: "main" }, { id: "other", depth: 0, parent: null }, { id: "c", depth: 1, parent: "other" },
    { id: "lone", depth: 0, parent: null },
  ];
  test("a nested space dropped on a top-level row of another group leaves its nesting", () => {
    expect(dropNesting(nodes, "a2", "lone")).toEqual({ parent: false });
    expect(dropNesting(nodes, "b", "other")).toEqual({ parent: false });
  });
  test("a space dropped on a nested row joins that row's parent", () => {
    expect(dropNesting(nodes, "lone", "c")).toEqual({ parent: "other" });
    expect(dropNesting(nodes, "a2", "b")).toEqual({ parent: "main" });
    expect(dropNesting(nodes, "b", "c")).toEqual({ parent: "other" });
  });
  test("reorders stay reorders", () => {
    expect(dropNesting(nodes, "a", "b")).toBeNull(); // siblings
    expect(dropNesting(nodes, "b", "main")).toBeNull(); // its own group's head
    expect(dropNesting(nodes, "lone", "other")).toBeNull(); // two top-level rows
    expect(dropNesting(nodes, "a", "a2")).toBeNull(); // under itself
    expect(dropNesting(nodes, "x", "a")).toBeNull();
  });
  test("dropped on the right side, a space hangs under that row", () => {
    expect(dropNesting(nodes, "lone", "other", true)).toEqual({ parent: "other" });
    expect(dropNesting(nodes, "lone", "c", true)).toEqual({ parent: "c" });
    expect(dropNesting(nodes, "c", "a2", true)).toEqual({ parent: "a2" });
    expect(dropNesting(nodes, "b", "main", true)).toBeNull(); // already under it
    expect(dropNesting(nodes, "main", "a2", true)).toBeNull(); // inside itself
    expect(dropNesting(nodes, "a", "a", true)).toBeNull();
  });
  test("the meta remembers a parent or the top, and drops the other", () => {
    const v = { v: 1, spaces: { a: { parent: "p", folder: "/f" }, b: { root: true } } };
    expect(withNesting(v, "a", false).spaces.a).toEqual({ folder: "/f", root: true });
    expect(withNesting(v, "b", "main").spaces.b).toEqual({ parent: "main" });
    expect(parentsOf(withNesting(v, "a", false))).toEqual({ a: false, b: false });
    expect(withWorktreeSpace(v, "b", "q", "/g").spaces.b).toEqual({ parent: "q", folder: "/g" });
  });
});

describe("programFolder", () => {
  const wt = "/w/drift/.claude/worktrees/otp";
  const claude = (labels) => ({ foreground: { argv: ["/u/.local/bin/claude", "--continue"], cwd: "/w/drift" }, labels });

  test("Claude after EnterWorktree: its claude.cwd label, not the process's folder left behind", () => {
    expect(programFolder(claude({ "claude.cwd": wt }))).toBe(wt);
  });
  test("Claude with no label yet: the process's folder", () => {
    expect(programFolder(claude({}))).toBe("/w/drift");
  });
  test("another program now in the front: a stale claude.cwd is ignored", () => {
    expect(programFolder({ foreground: { argv: ["codex"], cwd: "/w/scale" }, labels: { "claude.cwd": wt } })).toBe("/w/scale");
  });
  test("nothing known: empty", () => {
    expect(programFolder(null)).toBe("");
    expect(programFolder({})).toBe("");
  });
});

describe("newTabPlan / newTabFolder", () => {
  const agents = [{ address: "c1", tab: "t1", pane: "p2" }, { address: "c2", tab: "t2", pane: "p3" }];
  const panes = [{ pane: "p1", tab: "t1", cwd: "/w/drift" }, { pane: "p2", tab: "t1", cwd: "/w/drift/src" }, { pane: "p3", tab: "t2", cwd: "/w/x" }];
  test("the focused pane's agent and folder", () => {
    expect(newTabPlan({ tab: "t1", pane: "p2", agents, panes })).toEqual({ address: "c1", pane: "p2", cwd: "/w/drift/src" });
  });
  test("a shell beside the agent: the tab's agent, the shell's folder", () => {
    expect(newTabPlan({ tab: "t1", pane: "p1", agents, panes })).toEqual({ address: "c1", pane: "p1", cwd: "/w/drift" });
  });
  test("no pane given: the tab's first terminal", () => {
    expect(newTabPlan({ tab: "t1", agents, panes })).toEqual({ address: "c1", pane: "p1", cwd: "/w/drift" });
  });
  test("a tab without agents", () => {
    expect(newTabPlan({ tab: "t9", agents, panes })).toBeNull();
    expect(newTabPlan({ tab: null, agents, panes })).toBeNull();
  });
  test("the worktree wins only when it differs", () => {
    expect(newTabFolder("/w/.ez/a", "/w/drift")).toBe("/w/.ez/a");
    expect(newTabFolder("/w/.ez/a", null)).toBe("/w/.ez/a");
    expect(newTabFolder("/w/drift", "/w/drift")).toBeNull();
    expect(newTabFolder(null, "/w/drift")).toBeNull();
  });
});
