import { describe, expect, test } from "bun:test";
import { makeDrag, NEST_ZONE, spaceTargets, planSpaceDrop } from "../drag.js";
import { space } from "./tree-fixtures.js";

// main > [a, b]; other > [c]; lone; box (on machine "dev")
const tree = [
  { id: "main", depth: 0, parent: null }, { id: "a", depth: 1, parent: "main" }, { id: "b", depth: 1, parent: "main" },
  { id: "other", depth: 0, parent: null }, { id: "c", depth: 1, parent: "other" }, { id: "lone", depth: 0, parent: null },
];
const spaces = ["main", "a", "b", "other", "c", "lone"].map((id) => space(id)).concat(space("box", { machine: "dev" }));
const world = () => ({ spaces, tree });
const row = (id, x = 0, width = 100) => ({ kind: "row", id, x, width });
const header = (id, machine = null) => ({ kind: "header", id, machine, group: id });

describe("the drag state", () => {
  test("a press marks its own row; the move over another resolves its target", () => {
    const d = makeDrag({ targets: spaceTargets(world) });
    d.press("lone");
    expect(d.from).toBe("lone");
    expect(d.over).toEqual({ kind: "row", id: "lone", nest: false });
    expect(d.hover(row("other", 10))).toBe(true);
    expect(d.over).toEqual({ kind: "row", id: "other", nest: false });
    expect(d.hover(row("other", 11))).toBe(false); // nothing changed: no redraw
  });

  test("past the nest zone of a row the target nests", () => {
    const d = makeDrag({ targets: spaceTargets(world) });
    d.press("lone");
    d.hover(row("other", 100 * NEST_ZONE + 1));
    expect(d.over).toEqual({ kind: "row", id: "other", nest: true });
    d.hover(row("other", 100 * NEST_ZONE - 1));
    expect(d.over.nest).toBe(false);
    d.hover(row("lone", 90)); // never nests under itself
    expect(d.over).toEqual({ kind: "row", id: "lone", nest: false });
  });

  test("a row of another machine takes no drop", () => {
    const d = makeDrag({ targets: spaceTargets(world) });
    d.press("lone");
    d.hover(row("box", 90));
    expect(d.over).toBeNull();
    expect(d.release(row("box"))).toBeNull();
    expect(d.from).toBeNull();
  });

  test("a release on another row gives the drop; on its own row a click", () => {
    const d = makeDrag({ targets: spaceTargets(world) });
    d.press("lone");
    d.hover(row("other", 90));
    expect(d.release(row("other", 90))).toEqual({ from: "lone", target: { kind: "row", id: "other", nest: true }, click: false });
    expect(d.from).toBeNull();
    expect(d.over).toBeNull();
    d.press("lone");
    expect(d.release(row("lone"))).toEqual({ from: "lone", target: null, click: true });
  });

  test("a header lights for a space of its machine and takes the drop", () => {
    const d = makeDrag({ targets: spaceTargets(world) });
    d.press("lone");
    d.hover(header("g1"));
    expect(d.over).toEqual({ kind: "header", id: "g1", group: "g1" });
    d.hover(header("g-dev", "dev"));
    expect(d.over).toBeNull();
    d.hover(header("g1"));
    expect(d.release(header("g1"))).toEqual({ from: "lone", target: { kind: "header", id: "g1", group: "g1" }, click: false });
  });

  test("leaving the header it lit clears it; cancel clears everything", () => {
    const d = makeDrag({ targets: spaceTargets(world) });
    d.press("lone");
    d.hover(header("g1"));
    d.leave("header", "g1");
    expect(d.over).toBeNull();
    d.hover(header("g1"));
    d.cancel();
    expect(d.from).toBeNull();
    expect(d.over).toBeNull();
    expect(d.hover(row("other"))).toBe(false); // nothing pressed: nothing to resolve
  });

  test("marks: the row under the pointer shows nest, the dragged row fades", () => {
    const d = makeDrag({ targets: spaceTargets(world) });
    d.press("lone");
    d.hover(row("other", 90));
    expect(d.mark("other")).toBe("nest");
    d.hover(row("c", 5));
    expect(d.mark("c")).toBe("place");
    expect(d.mark("other")).toBeNull();
    expect(d.faded("lone")).toBe(true);
    expect(d.faded("c")).toBe(false);
    d.hover(row("lone"));
    expect(d.faded("lone")).toBe(false);
  });
});

describe("Spaces drops, as dropSpace did them", () => {
  const ids = ["main", "a", "b", "other", "c", "lone"];
  const plan = (from, onto, under) => planSpaceDrop({ tree, ids, from, onto, under });

  test("reorder: a drop takes the row's place (space.move index is 1-based)", () => {
    expect(plan("lone", "a", false)).toEqual({ nest: { parent: "main" }, move: 2 }); // a nested row: joins its parent
    expect(plan("main", "other", false)).toEqual({ nest: null, move: 4 });
    expect(plan("a", "a", false)).toEqual({ nest: null, move: null });
  });

  test("a drop on a nested row of another family joins its parent and takes its place", () => {
    expect(plan("lone", "c", false)).toEqual({ nest: { parent: "other" }, move: 5 });
    expect(plan("b", "c", false)).toEqual({ nest: { parent: "other" }, move: 5 });
  });

  test("a nested space dropped on a top-level row leaves its nesting", () => {
    expect(plan("a", "lone", false)).toEqual({ nest: { parent: false }, move: 6 });
  });

  test("nest: dropped on the right side it hangs under the row, right after it", () => {
    expect(plan("lone", "other", true)).toEqual({ nest: { parent: "other" }, move: 5 });
    expect(plan("main", "other", true)).toEqual({ nest: { parent: "other" }, move: 4 }); // from before it: indexes count with `from` out
    expect(plan("b", "main", true)).toEqual(null); // already under it: nothing happens
    expect(plan("main", "a", true)).toBeNull(); // inside itself
  });

  test("unknown ids change nothing", () => {
    expect(plan("zzz", "a", false)).toEqual({ nest: null, move: null });
    expect(plan("lone", "zzz", false)).toEqual({ nest: null, move: null });
  });
});
