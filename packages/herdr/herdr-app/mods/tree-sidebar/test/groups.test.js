import { describe, expect, test } from "bun:test";
import { groupsOf, groupOf, withGroup, withNewGroup, withRenamedGroup, withoutGroup, withGroupMinimized, orderByGroups, withGroupHeaders, rootOf, familyOf, newGroupId } from "../groups.js";
import { buildTree } from "../tree.js";
import { agent, space } from "./tree-fixtures.js";

const meta = (o = {}) => ({
  v: 1,
  groups: [{ id: "g1", name: "work", machine: null }, { id: "g2", name: "play", machine: null }, { id: "g3", name: "box", machine: "dev" }],
  spaces: {},
  ...o,
});
const node = (id, o = {}) => ({ id, depth: 0, parent: null, machine: null, agents: [], ...o });
const rowsOf = (list) => list.map(([id, depth = 0, machine = null]) => ({ id, depth, machine }));
const ids = (rows) => rows.map((r) => r.id);

describe("groupsOf", () => {
  test("lists groups in order, filtered by machine", () => {
    expect(groupsOf(meta()).map((g) => g.id)).toEqual(["g1", "g2", "g3"]);
    expect(groupsOf(meta(), null).map((g) => g.id)).toEqual(["g1", "g2"]);
    expect(groupsOf(meta(), "dev").map((g) => g.id)).toEqual(["g3"]);
  });
  test("drops malformed entries and repeated ids; no doc is no groups", () => {
    const m = meta({ groups: [{ id: "a", name: "A" }, null, { name: "x" }, { id: "a", name: "again" }, { id: "b" }] });
    expect(groupsOf(m)).toEqual([{ id: "a", name: "A", machine: null, minimized: false }]);
    expect(groupsOf(null)).toEqual([]);
  });
});

describe("groupOf", () => {
  const tree = [node("a"), node("b", { depth: 1, parent: "a" }), node("c", { depth: 2, parent: "b" }), node("d")];
  test("a space reads its own group", () => {
    expect(groupOf(meta({ spaces: { d: { group: "g2" } } }), tree, "d")).toBe("g2");
  });
  test("a nested space reads its root's group, whatever its own entry says", () => {
    const m = meta({ spaces: { a: { group: "g1" }, c: { group: "g2" } } });
    expect(groupOf(m, tree, "b")).toBe("g1");
    expect(groupOf(m, tree, "c")).toBe("g1");
  });
  test("an unknown group id reads as Ungrouped", () => {
    expect(groupOf(meta({ spaces: { d: { group: "gone" } } }), tree, "d")).toBeNull();
    expect(groupOf(meta(), tree, "d")).toBeNull();
  });
  test("a parent loop or an unlisted space does not hang", () => {
    const loop = [node("x", { parent: "y" }), node("y", { parent: "x" })];
    expect(groupOf(meta(), loop, "x")).toBeNull();
    expect(groupOf(meta({ spaces: { z: { group: "g1" } } }), [], "z")).toBe("g1");
  });
});

describe("withGroup", () => {
  test("sets and clears a family's group, keeping other keys and dropping empty entries", () => {
    const m = meta({ spaces: { a: { skip: true }, b: { group: "g1" } } });
    const on = withGroup(m, ["a", "b", "c"], "g2");
    expect(on.spaces).toEqual({ a: { skip: true, group: "g2" }, b: { group: "g2" }, c: { group: "g2" } });
    expect(withGroup(on, ["a", "b", "c"], null).spaces).toEqual({ a: { skip: true } });
    expect(m.spaces.b.group).toBe("g1");
  });
  test("starts from nothing", () => {
    expect(withGroup(null, ["a"], "g1")).toEqual({ v: 1, spaces: { a: { group: "g1" } } });
  });
});

describe("withNewGroup / withRenamedGroup", () => {
  test("appends a trimmed group on its machine", () => {
    const m = withNewGroup(meta(), { id: "g9", name: "  new  ", machine: "dev" });
    expect(groupsOf(m).at(-1)).toEqual({ id: "g9", name: "new", machine: "dev", minimized: false });
  });
  test("a name must be non-empty, an id new", () => {
    const m = meta();
    expect(withNewGroup(m, { id: "g9", name: "   " })).toBe(m);
    expect(withNewGroup(m, { id: "g1", name: "dup" })).toBe(m);
    expect(withRenamedGroup(m, "g1", "")).toBe(m);
    expect(withRenamedGroup(m, "nope", "x")).toBe(m);
  });
  test("renames only the name", () => {
    const m = withRenamedGroup(withGroupMinimized(meta(), "g1", true), "g1", " job ");
    expect(groupsOf(m)[0]).toEqual({ id: "g1", name: "job", machine: null, minimized: true });
  });
});

describe("withoutGroup / withGroupMinimized", () => {
  test("delete removes the group and clears its members", () => {
    const m = meta({ spaces: { a: { group: "g1", skip: true }, b: { group: "g1" }, c: { group: "g2" } } });
    const out = withoutGroup(m, "g1");
    expect(groupsOf(out).map((g) => g.id)).toEqual(["g2", "g3"]);
    expect(out.spaces).toEqual({ a: { skip: true }, c: { group: "g2" } });
  });
  test("minimize toggles the flag, restore drops it", () => {
    const on = withGroupMinimized(meta(), "g2", true);
    expect(groupsOf(on).map((g) => g.minimized)).toEqual([false, true, false]);
    expect(on.groups[1]).toEqual({ id: "g2", name: "play", machine: null, minimized: true });
    expect(withGroupMinimized(on, "g2", false).groups[1]).toEqual({ id: "g2", name: "play", machine: null });
  });
});

describe("orderByGroups", () => {
  test("no groups: the rows as they came", () => {
    const rows = rowsOf([["a"], ["b"]]);
    expect(orderByGroups(rows, { v: 1, spaces: { a: { group: "g1" } } })).toBe(rows);
  });
  test("sorts families by group order, Ungrouped last, stable inside a group", () => {
    const rows = rowsOf([["u1"], ["p1"], ["w1"], ["p2"], ["w2"], ["u2"]]);
    const m = meta({ spaces: { p1: { group: "g2" }, p2: { group: "g2" }, w1: { group: "g1" }, w2: { group: "g1" } } });
    expect(ids(orderByGroups(rows, m))).toEqual(["w1", "w2", "p1", "p2", "u1", "u2"]);
  });
  test("a family stays together under its root's group", () => {
    const rows = rowsOf([["u"], ["r", 0], ["r-wt", 1], ["r-wt2", 2], ["x"]]);
    const m = meta({ spaces: { r: { group: "g1" }, "r-wt": { group: "g2" } } });
    expect(ids(orderByGroups(rows, m))).toEqual(["r", "r-wt", "r-wt2", "u", "x"]);
  });
  test("machines keep their first-appearance order and use their own groups", () => {
    const rows = rowsOf([["l1"], ["d1", 0, "dev"], ["l2"], ["d2", 0, "dev"]]);
    const m = meta({ spaces: { l2: { group: "g2" }, d2: { group: "g3" }, d1: { group: "g1" } } });
    // d1's group g1 is a this-computer group: on "dev" it reads as Ungrouped.
    expect(ids(orderByGroups(rows, m))).toEqual(["l2", "l1", "d2", "d1"]);
  });
  test("works on nestSpaces-shaped entries through the accessors", () => {
    const entries = [{ item: { w: { id: "a" } }, depth: 0 }, { item: { w: { id: "b" } }, depth: 0 }];
    const out = orderByGroups(entries, meta({ spaces: { b: { group: "g1" } } }), { idOf: (e) => e.item.w.id, machineOf: () => null });
    expect(out.map((e) => e.item.w.id)).toEqual(["b", "a"]);
  });
});

describe("withGroupHeaders", () => {
  const world = () => {
    const spaces = [space("w1"), space("w1-wt"), space("p1"), space("u1"), space("d1", { machine: "dev" })];
    const agents = [agent("a1", "w1", 1, { status: "working" }), agent("a2", "w1-wt", 1, { status: "idle" }), agent("a3", "p1", 1, { status: "working" })];
    const tree = buildTree({ spaces, agents, parents: { "w1-wt": "w1" } });
    const m = meta({ spaces: { w1: { group: "g1" }, p1: { group: "g2" }, d1: {} } });
    return { tree, m };
  };
  const shape = (nodes) => nodes.map((n) => (n.group ? `[${n.group.id ?? "-"}]` : n.id));
  const local = (nodes) => nodes.filter((n) => n.machine === null);

  test("a machine with no groups gives the tree unchanged", () => {
    const { tree } = world();
    expect(withGroupHeaders(tree, { v: 1, spaces: {} })).toBe(tree);
    const only = withGroupHeaders(tree, meta({ groups: [{ id: "g3", name: "box", machine: "dev" }] }));
    expect(local(only)).toEqual(local(tree));
    expect(shape(only).filter((s) => s.startsWith("["))).toEqual(["[g3]", "[-]"]);
  });

  test("headers lead each group's spaces, Ungrouped last, families kept together", () => {
    const { tree, m } = world();
    const out = local(withGroupHeaders(tree, m));
    expect(shape(out)).toEqual(["[g1]", "w1", "w1-wt", "[g2]", "p1", "[-]", "u1"]);
    expect(out[0]).toEqual({
      id: "group:g1", depth: 0, machine: null,
      group: { id: "g1", name: "work", collapsed: false, peeked: false, minimized: false, counts: [{ status: "working", count: 1 }, { status: "idle", count: 1 }] },
    });
    expect(out.at(-2).group).toMatchObject({ id: null, name: "Ungrouped", ungrouped: true, collapsed: false });
    expect(out.at(-2).id).toBe("group:ungrouped:");
  });

  test("a collapsed group drops its spaces but keeps its counts; a peeked one shows them", () => {
    const { tree, m } = world();
    const shut = local(withGroupHeaders(tree, m, { collapsed: new Set(["g1"]) }));
    expect(shape(shut)).toEqual(["[g1]", "[g2]", "p1", "[-]", "u1"]);
    expect(shut[0].group).toMatchObject({ collapsed: true, peeked: false, counts: [{ status: "working", count: 1 }, { status: "idle", count: 1 }] });
    const peek = local(withGroupHeaders(tree, m, { collapsed: new Set(["g1"]), peeked: "g1" }));
    expect(shape(peek)).toEqual(["[g1]", "w1", "w1-wt", "[g2]", "p1", "[-]", "u1"]);
    expect(peek[0].group).toMatchObject({ collapsed: true, peeked: true });
  });

  test("an empty group still has a header; a deleted group's spaces are Ungrouped; groups stay in their machine", () => {
    const { tree } = world();
    const m = meta({ groups: [{ id: "g1", name: "work", machine: null }, { id: "g3", name: "box", machine: "dev" }], spaces: { w1: { group: "gone" }, d1: { group: "g3" } } });
    const out = withGroupHeaders(tree, m);
    expect(shape(local(out))).toEqual(["[g1]", "[-]", "w1", "w1-wt", "p1", "u1"]);
    expect(shape(out.filter((n) => n.machine === "dev"))).toEqual(["[g3]", "d1", "[-]"]);
  });

  test("the Ungrouped header is never collapsed", () => {
    const { tree, m } = world();
    const out = withGroupHeaders(tree, m, { collapsed: new Set([null, "ungrouped"]) });
    expect(shape(local(out))).toContain("u1");
  });
});

describe("rootOf / familyOf / newGroupId", () => {
  const tree = [node("a"), node("b", { depth: 1, parent: "a" }), node("c", { depth: 2, parent: "b" }), node("d"), node("e", { depth: 1, parent: "d" })];
  test("any member of a nesting resolves to the same root and family", () => {
    for (const id of ["a", "b", "c"]) { expect(rootOf(tree, id)).toBe("a"); expect(familyOf(tree, id)).toEqual(["a", "b", "c"]); }
    expect(familyOf(tree, "e")).toEqual(["d", "e"]);
    expect(familyOf(tree, "d")).toEqual(["d", "e"]);
  });
  test("an unlisted space is its own family; a loop does not hang", () => {
    expect(familyOf(tree, "zz")).toEqual(["zz"]);
    expect(familyOf([node("x", { parent: "y" }), node("y", { parent: "x" })], "x").length).toBeGreaterThan(0);
  });
  test("dropping a worktree on a header groups the whole family, nesting untouched", () => {
    const m = withGroup(meta({ spaces: { b: { parent: "a" } } }), familyOf(tree, "c"), "g2");
    expect(m.spaces.a).toEqual({ group: "g2" });
    expect(m.spaces.b).toEqual({ parent: "a", group: "g2" });
    expect(groupOf(m, tree, "c")).toBe("g2");
    expect(withGroup(m, familyOf(tree, "c"), null).spaces).toEqual({ b: { parent: "a" } });
  });
  test("group ids are short and distinct", () => {
    const a = newGroupId(), b = newGroupId();
    expect(a).toMatch(/^g-[0-9a-z]{6}$/);
    expect(a).not.toBe(b);
    expect(newGroupId(() => 0)).toBe("g-000000");
  });
});

describe("withFamilyGroup", () => {
  test("only the root stores the group; nested spaces lose theirs", async () => {
    const { withFamilyGroup } = await import("../groups.js");
    const meta = { v: 1, groups: [{ id: "g1", name: "a" }], spaces: { w: { parent: "r", group: "old" } } };
    const out = withFamilyGroup(meta, ["r", "w"], "g1");
    expect(out.spaces.r).toEqual({ group: "g1" });
    expect(out.spaces.w).toEqual({ parent: "r" });
  });
});
