import { test, expect, describe } from "bun:test";
import { foldMinimizedGroups, foldMinimized, alpha, initial, agentText, age, cardGroups, statusSummary, reviewProgress, reviewsBySpace, nestCards, reorderAgents, reorderIndex } from "../cards-model.js";

test("alpha appends or replaces the alpha byte", () => {
  expect(alpha("#58a8e1", 0.5)).toBe("#58a8e180");
  expect(alpha("#58a8e1ff", 0)).toBe("#58a8e100");
  expect(alpha("red", 0.5)).toBe("red");
});

test("initial takes the first letter or emoji", () => {
  expect(initial("herdr-app")).toBe("H");
  expect(initial("🚀 launch")).toBe("🚀");
  expect(initial("")).toBe("?");
});

test("agent text prefers pane and named tab over the program", () => {
  const p = { name: "Claude Code" };
  expect(agentText({ tabName: "2", title: "" }, p)).toEqual({ name: "Claude Code", detail: null, programName: "Claude Code" });
  expect(agentText({ tabName: "review", title: "✳ Fix the parser" }, p).name).toBe("review");
  expect(agentText({ tabName: "review", title: "✳ Fix the parser" }, p).detail).toBe("Fix the parser");
  expect(agentText({ paneName: "api", tabName: "review" }, p).name).toBe("api");
  expect(agentText({ tabName: null, title: "⠂ Claude Code" }, p).detail).toBeNull();
  expect(agentText({ address: "t27", title: "t27" }, p).detail).toBeNull();
  // A tab named after the title, cut short, doesn't repeat it.
  expect(agentText({ tabName: "Interactive session failing", title: "✳ Interactive session failing on login" }, p).detail).toBeNull();
  expect(agentText({ tabName: "interactive…", title: "Interactive session" }, p).detail).toBeNull();
});

test("age is coarse", () => {
  expect(age(0, 45_000)).toBe("45s");
  expect(age(0, 185_000)).toBe("3m");
  expect(age(0, 7_200_000)).toBe("2h");
  expect(age(null, 1)).toBeNull();
});

test("worktrees group under the main space before them", () => {
  const g = cardGroups([{ id: "a", depth: 0 }, { id: "b", depth: 1 }, { id: "c", depth: 0 }]);
  expect(g.map((x) => [x.main.id, x.worktrees.map((w) => w.id)])).toEqual([["a", ["b"]], ["c", []]]);
});

test("status summary orders by urgency", () => {
  expect(statusSummary([{ status: "idle" }, { status: "blocked" }, { status: "idle" }]))
    .toEqual([{ status: "blocked", count: 1 }, { status: "idle", count: 2 }]);
});

test("reviewProgress reads the codediff labels", () => {
  expect(reviewProgress({ "codediff.left": "3", "codediff.total": "10" })).toEqual({ left: 3, total: 10 });
  expect(reviewProgress({ "codediff.left": "0", "codediff.total": "4" })).toEqual({ left: 0, total: 4 });
  expect(reviewProgress({ "codediff.left": "9", "codediff.total": "4" })).toEqual({ left: 4, total: 4 });
  expect(reviewProgress({ "codediff.total": "4" })).toBeNull();
  expect(reviewProgress({ "codediff.left": "0", "codediff.total": "0" })).toBeNull();
  expect(reviewProgress(undefined)).toBeNull();
});

test("reviewsBySpace lists codediff reviews per space, any program", () => {
  const spaces = [{ id: "s1", tabs: [{ id: "a", index: 1, name: "code", named: true }, { id: "b", index: 2, name: "2", named: false }] }, { id: "s2", tabs: [{ id: "c", index: 1 }] }];
  const panes = [
    { pane: "p1", tab: "a", terminal: "t1", name: null },
    { pane: "p2", tab: "b", terminal: "t2", name: null },
    { pane: "p3", tab: "c", terminal: "t3" },
    { pane: "p4", tab: "c", terminal: null },
  ];
  const labels = new Map([
    ["t1", { "codediff.left": "2", "codediff.total": "5" }],
    ["t2", { "codediff.left": "0", "codediff.total": "3" }],
    ["t3", {}],
  ]);
  const m = reviewsBySpace(panes, spaces, labels, "t1");
  expect(m.get("s1")).toEqual([
    { terminal: "t1", pane: "p1", name: "code", tabIndex: 1, left: 2, total: 5, focused: true },
    { terminal: "t2", pane: "p2", name: "Review", tabIndex: 2, left: 0, total: 3, focused: false },
  ]);
  expect(m.has("s2")).toBe(false);
});

test("nestCards: deeper worktrees hang under the nearest one a level up", () => {
  const n = (id, depth) => ({ id, depth });
  const tree = nestCards([n("a", 1), n("a1", 2), n("a2", 2), n("b", 1), n("b1", 2)]);
  const shape = (xs) => xs.map((x) => [x.node.id, shape(x.children)]);
  expect(shape(tree)).toEqual([["a", [["a1", []], ["a2", []]]], ["b", [["b1", []]]]]);
});

test("foldMinimized hides minimized spaces behind a +N more entry per sibling list", async () => {
  const { foldMinimized } = await import("../cards-model.js");
  const n = (id, depth, extra = {}) => ({ id, depth, agents: [], ...extra });
  const nodes = [n("a", 0), n("a1", 1, { agents: [{ status: "blocked" }] }), n("a2", 1), n("b", 0), n("b1", 1), n("c", 0, { active: true })];
  expect(foldMinimized(nodes, new Set())).toBe(nodes);
  const ids = (xs) => xs.map((x) => x.id);
  // A worktree folds under its parent; a top-level space with its nesting folds at the end.
  const out = foldMinimized(nodes, new Set(["a1", "b"]));
  expect(ids(out)).toEqual(["a", "a2", "more:a", "c", "more:top:"]);
  expect(out[2].depth).toBe(1);
  expect(out[2].more).toMatchObject({ key: "a", count: 1, agents: [{ status: "blocked" }], open: false });
  expect(out[2].more.spaces.map((s) => [s.id, s.depth])).toEqual([["a1", 0]]);
  // A folded top-level space carries its nesting into the card, one level in.
  expect(out[4].more.spaces.map((s) => [s.id, s.depth])).toEqual([["b", 0], ["b1", 1]]);
  expect(out[4].more.count).toBe(1);
  // An open fold keeps them, marked.
  const opened = foldMinimized(nodes, new Set(["a1", "b"]), new Set(["a"]));
  expect(ids(opened)).toEqual(["a", "a1", "a2", "more:a", "c", "more:top:"]);
  expect(opened[1].minimized).toBe(true);
  expect(opened[3].more.open).toBe(true);
  // The active space folds too.
  expect(ids(foldMinimized(nodes, new Set(["c"])))).toEqual(["a", "a1", "a2", "b", "b1", "more:top:"]);
  // A minimized space under a minimized one follows its fold: one "show fewer", not one per level.
  const nested = foldMinimized(nodes, new Set(["b", "b1"]), new Set(["top:", "b"]));
  expect(ids(nested)).toEqual(["a", "a1", "a2", "b", "b1", "c", "more:top:"]);
  expect(nested[4].minimized).toBe(true);
  expect(ids(foldMinimized(nodes, new Set(["b", "b1"])))).toEqual(["a", "a1", "a2", "c", "more:top:"]);
});

test("minimizedIds holds the minimized spaces and their nesting", async () => {
  const { minimizedIds } = await import("../cards-model.js");
  const n = (id, depth) => ({ id, depth });
  const nodes = [n("a", 0), n("a1", 1), n("a11", 2), n("a2", 1), n("b", 0), n("b1", 1)];
  expect([...minimizedIds(nodes, new Set(["a1", "b"]))]).toEqual(["a1", "a11", "b", "b1"]);
  expect(minimizedIds(nodes, new Set()).size).toBe(0);
});

describe("reorderAgents", () => {
  const rows = [{ tab: 1, x: "a" }, { tab: 2, x: "b1" }, { tab: 2, x: "b2" }, { tab: 3, x: "c" }];
  const xs = (l) => l.map((r) => r.x);
  test("before and after a tab, its rows kept together", () => {
    expect(xs(reorderAgents(rows, 1, 3, true))).toEqual(["b1", "b2", "c", "a"]);
    expect(xs(reorderAgents(rows, 3, 2, false))).toEqual(["a", "c", "b1", "b2"]);
    expect(xs(reorderAgents(rows, 2, 1, false))).toEqual(["b1", "b2", "a", "c"]);
  });
  test("an unknown tab leaves the order", () => {
    expect(reorderAgents(rows, 9, 1, false)).toBe(rows);
    expect(reorderAgents(rows, 1, 9, false)).toBe(rows);
  });
});

describe("reorderIndex", () => {
  test("down and up, before and after", () => {
    expect(reorderIndex(0, 2, true)).toBe(2);
    expect(reorderIndex(0, 2, false)).toBe(1);
    expect(reorderIndex(3, 1, false)).toBe(1);
    expect(reorderIndex(3, 1, true)).toBe(2);
  });
  test("already there", () => {
    expect(reorderIndex(0, 1, false)).toBe(null);
    expect(reorderIndex(2, 1, true)).toBe(null);
  });
});

describe("foldMinimizedGroups", () => {
  const head = (id, machine, o = {}) => ({ id: `group:${id}`, depth: 0, machine, group: { id, name: id, collapsed: false, peeked: false, minimized: false, counts: [], ...o } });
  const sp = (id, machine = null, agents = []) => ({ id, depth: 0, machine, agents });
  const ids = (l) => l.map((n) => n.id);
  test("nothing minimized: the nodes as they were", () => {
    const nodes = [head("a", null), sp("x")];
    expect(foldMinimizedGroups(nodes)).toBe(nodes);
  });
  test("a minimized group and its spaces go; a more row ends the machine section", () => {
    const nodes = [
      head("a", null), sp("x"), head("b", null, { minimized: true, counts: [{ status: "idle", count: 1 }] }), sp("y", null, [{ status: "idle" }]), sp("z"),
      head("ungrouped", null, { id: null, ungrouped: true }), sp("u"),
      head("c", "dev"), sp("d1", "dev"),
    ];
    const out = foldMinimizedGroups(nodes);
    expect(ids(out)).toEqual(["group:a", "x", "group:ungrouped", "u", "more:groups:", "group:c", "d1"]);
    const more = out.find((n) => n.moreGroups);
    expect(more.moreGroups.count).toBe(1);
    expect(more.moreGroups.groups.map((g) => g.id)).toEqual(["b"]);
    expect(more.moreGroups.groups[0].agents).toHaveLength(1);
    expect(more.machine).toBe(null);
  });
  test("a remote machine's last group minimized: its row ends the list", () => {
    const out = foldMinimizedGroups([head("c", "dev", { minimized: true }), sp("d1", "dev"), head("e", "dev"), sp("d2", "dev")]);
    expect(ids(out)).toEqual(["group:e", "d2", "more:groups:dev"]);
  });
  test("a scope keeps the space fold's ids apart", () => {
    const nodes = [sp("m1"), sp("m2")];
    expect(foldMinimized(nodes, new Set(["m2"]), new Set(), ":group:a").at(-1).id).toBe("more:top::group:a");
  });
});
