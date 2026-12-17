import { describe, expect, test } from "bun:test";
import { withGroupHeaders } from "../agent-model/space-meta.js";
import { buildTree } from "../tree.js";
import { agent, space } from "./tree-fixtures.js";

const meta = (o = {}) => ({
  v: 1,
  groups: [{ id: "g1", name: "work", machine: null }, { id: "g2", name: "play", machine: null }, { id: "g3", name: "box", machine: "dev" }],
  spaces: {},
  ...o,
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
