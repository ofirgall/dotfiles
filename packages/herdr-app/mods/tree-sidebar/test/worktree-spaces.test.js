import { describe, expect, test } from "bun:test";
import { planWorktreeMoves, parentsOf, foldersOf, withWorktreeSpace, moveKey } from "../worktree-spaces.js";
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
      tabName: "Shared chrome IdP", terminals: ["t112", "t12t"], top: "/w/.ez/shared-idp-chrome", name: "shared-idp-chrome", into: null,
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
