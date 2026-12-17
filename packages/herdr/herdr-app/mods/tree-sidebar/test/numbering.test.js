import { describe, expect, test } from "bun:test";
import { buildTree } from "../tree.js";
import { agentLabels, agentNumbers, currentEntry, entries, jumpNumbers, moveAction, spaceForJump, step } from "../numbering.js";
import { withGroupHeaders } from "../agent-model/space-meta.js";
import { foldMinimizedGroups } from "../cards-model.js";
import { agent, gitInfo, space } from "./tree-fixtures.js";

const ids = (n) => Array.from({ length: n }, (_, i) => space(`s${i + 1}`));
const obj = (m) => Object.fromEntries(m);

describe("jumpNumbers", () => {
  test("numbers 1..9 then 0 for the tenth", () => {
    const m = jumpNumbers(buildTree({ spaces: ids(11) }), new Set());
    expect(obj(m).s1).toBe("1");
    expect(obj(m).s9).toBe("9");
    expect(obj(m).s10).toBe("0");
    expect(m.has("s11")).toBe(false);
  });
  test("a skipped space shows none and the next shifts up", () => {
    const m = jumpNumbers(buildTree({ spaces: ids(3) }), new Set(["s2"]));
    expect(m.has("s2")).toBe(false);
    expect(m.get("s3")).toBe("2");
  });
  test("the 0 command selects the tenth space", () => {
    const t = buildTree({ spaces: ids(10) });
    expect(spaceForJump(t, new Set(), 0)).toBe("s10");
    expect(spaceForJump(t, new Set(), "2")).toBe("s2");
    expect(spaceForJump(buildTree({ spaces: ids(3) }), new Set(), 5)).toBeNull();
  });
  test("skip given as array; skipped ten leaves 0 for the next", () => {
    const t = buildTree({ spaces: ids(11) });
    expect(spaceForJump(t, ["s1"], 0)).toBe("s11");
  });
  test("numbers follow tree order including worktrees", () => {
    const spaces = [space("m"), space("o"), space("w")];
    const git = { m: gitInfo("/r/.git", false), w: gitInfo("/r/.git", true) };
    const m = jumpNumbers(buildTree({ spaces, git }), new Set());
    expect(obj(m)).toEqual({ m: "1", w: "2", o: "3" });
  });
});

describe("agentNumbers", () => {
  test("numbered across the tree", () => {
    const t = buildTree({
      spaces: [space("s1"), space("s2")],
      agents: [agent("a", "s1", 1), agent("b", "s1", 2), agent("c", "s2", 1)],
    });
    expect(obj(agentNumbers(t))).toEqual({ a: 1, b: 2, c: 3 });
  });
  test("a skipped space's agents get no number and later ones close up", () => {
    const t = buildTree({
      spaces: [space("s1"), space("s2"), space("s3")],
      agents: [agent("a", "s1", 1), agent("b", "s2", 1), agent("c", "s3", 1)],
    });
    expect(obj(agentNumbers(t, new Set(["s2"])))).toEqual({ a: 1, c: 2 });
  });
  test("collapsed spaces do not count", () => {
    const t = buildTree({
      spaces: [space("s1"), space("s2")],
      agents: [agent("a", "s1", 1), agent("c", "s2", 1)],
      expandedOverrides: { s1: false },
    });
    expect(obj(agentNumbers(t))).toEqual({ c: 1 });
  });
});

describe("agentLabels", () => {
  test("1..9 then 0 for the tenth, none from the eleventh", () => {
    const t = buildTree({
      spaces: [space("s1")],
      agents: Array.from({ length: 12 }, (_, i) => agent(`a${i + 1}`, "s1", i + 1)),
    });
    const m = obj(agentLabels(t));
    expect(m.a1).toBe("1");
    expect(m.a9).toBe("9");
    expect(m.a10).toBe("0");
    expect("a11" in m || "a12" in m).toBe(false);
  });
});

describe("entries, currentEntry and step", () => {
  const t = () => buildTree({
    spaces: [space("s1", { active: true }), space("s2")],
    agents: [agent("a", "s1", 1), agent("b", "s1", 2, { focused: true }), agent("c", "s2", 1)],
  });
  test("entries in tree order", () => {
    expect(entries(t()).map((e) => e.id ?? e.address)).toEqual(["s1", "a", "b", "s2", "c"]);
  });
  test("current is the focused agent, else the active space", () => {
    expect(currentEntry(t())).toEqual({ kind: "agent", address: "b", space: "s1" });
    const none = buildTree({ spaces: [space("s1", { active: true })], agents: [agent("a", "s1", 1)] });
    expect(currentEntry(none)).toEqual({ kind: "space", id: "s1" });
    expect(currentEntry(buildTree({ spaces: [space("s1")] }))).toBeNull();
    expect(currentEntry(t(), { agent: "c", space: "s2" }).address).toBe("c");
  });
  test("next entry from a space whose second agent is focused skips its agents", () => {
    const list = entries(t());
    const e = step(list, { kind: "space", id: "s1" }, 1, { focusedAgent: "b" });
    expect(e).toEqual({ kind: "space", id: "s2" });
    // and from the agent itself
    expect(step(list, currentEntry(t()), 1)).toEqual({ kind: "space", id: "s2" });
  });
  test("prev from the first agent passes its own space row", () => {
    const list = entries(t());
    expect(step(list, { kind: "agent", address: "a", space: "s1" }, -1)).toEqual({ kind: "agent", address: "c", space: "s2" });
  });
  test("wraps both ways", () => {
    const list = entries(t());
    expect(step(list, { kind: "agent", address: "c", space: "s2" }, 1)).toEqual({ kind: "space", id: "s1" });
    expect(step(list, { kind: "space", id: "s1" }, -1)).toEqual({ kind: "agent", address: "c", space: "s2" });
  });
  test("no wrap stops at the ends", () => {
    const list = entries(t());
    expect(step(list, { kind: "agent", address: "c", space: "s2" }, 1, { wrap: false })).toBeNull();
    expect(step(list, { kind: "space", id: "s1" }, -1, { wrap: false })).toBeNull();
  });
  test("agentsOnly follows agent order and wraps", () => {
    const list = entries(t());
    const opts = { agentsOnly: true };
    expect(step(list, { kind: "agent", address: "b", space: "s1" }, 1, opts).address).toBe("c");
    expect(step(list, { kind: "agent", address: "c", space: "s2" }, 1, opts).address).toBe("a");
    expect(step(list, { kind: "agent", address: "a", space: "s1" }, -1, opts).address).toBe("c");
    expect(step(list, { kind: "space", id: "s2" }, 1, opts).address).toBe("c");
    expect(step(list, null, 1, opts).address).toBe("a");
    expect(step(list, null, -1, opts).address).toBe("c");
    expect(step(entries(buildTree({ spaces: [space("x")] })), null, 1, opts)).toBeNull();
  });
  test("no current: forward starts first, backward last", () => {
    const list = entries(t());
    expect(step(list, null, 1)).toEqual({ kind: "space", id: "s1" });
    expect(step(list, null, -1).address).toBe("c");
  });
  test("a single space steps to nothing new", () => {
    expect(step(entries(buildTree({ spaces: [space("x")] })), { kind: "space", id: "x" }, 1)).toBeNull();
  });
});

describe("moveAction", () => {
  test("agent in tab 1 of 2 moves down to tab position 2", () => {
    const a = agent("a", "s1", 1), b = agent("b", "s1", 2);
    const t = buildTree({ spaces: [space("s1")], agents: [a, b] });
    expect(moveAction(t, { kind: "agent", address: "a", space: "s1" }, 1)).toEqual({ run: ["tab.move", { id: a.tab, index: 2 }] });
    expect(moveAction(t, { kind: "agent", address: "a", space: "s1" }, -1)).toBeNull();
    expect(moveAction(t, { kind: "agent", address: "b", space: "s1" }, -1)).toEqual({ run: ["tab.move", { id: b.tab, index: 1 }] });
  });
  test("agent move passes tabs without shown agents and agents sharing its tab", () => {
    const t = buildTree({
      spaces: [space("s1")],
      agents: [agent("a", "s1", 1), agent("a2", "s1", 1), agent("b", "s1", 4)],
    });
    expect(moveAction(t, { kind: "agent", address: "a", space: "s1" }, 1).run[1].index).toBe(4);
  });
  test("collapsed space gives no agent move", () => {
    const t = buildTree({ spaces: [space("s1")], agents: [agent("a", "s1", 1), agent("b", "s1", 2)], mode: "collapsed" });
    expect(moveAction(t, { kind: "agent", address: "a", space: "s1" }, 1)).toBeNull();
  });
  // Plays an action's space.move steps as the app does (out, then back in at index-1).
  const after = (t, action) => {
    const order = [...t].sort((x, y) => x.position - y.position).map((s) => s.id);
    if (!action) return order;
    for (const [name, { id, index }] of [action.run, ...(action.rest || [])]) {
      expect(name).toBe("space.move");
      order.splice(index - 1, 0, ...order.splice(order.indexOf(id), 1));
    }
    return order;
  };
  test("space swaps with its neighbour", () => {
    const t = buildTree({ spaces: ids(3) });
    expect(moveAction(t, { kind: "space", id: "s1" }, 1)).toEqual({ run: ["space.move", { id: "s2", index: 1 }] });
    expect(after(t, moveAction(t, { kind: "space", id: "s3" }, -1))).toEqual(["s1", "s3", "s2"]);
    expect(moveAction(t, { kind: "space", id: "s1" }, -1)).toBeNull();
    expect(moveAction(t, { kind: "space", id: "s3" }, 1)).toBeNull();
    expect(moveAction(t, null, 1)).toBeNull();
  });
  describe("worktree groups", () => {
    // spaces: [A, m, w1, w2, Z]; m leads a group of three
    const spaces = ["A", "m", "w1", "w2", "Z"].map((id) => space(id));
    const git = { m: gitInfo("/r/.git", false), w1: gitInfo("/r/.git", true), w2: gitInfo("/r/.git", true) };
    const t = buildTree({ spaces, git });
    test("a main space moves its whole group past the next space", () => {
      expect(after(t, moveAction(t, { kind: "space", id: "m" }, 1))).toEqual(["A", "Z", "m", "w1", "w2"]);
    });
    test("moving up passes the previous space as a block", () => {
      expect(after(t, moveAction(t, { kind: "space", id: "m" }, -1))).toEqual(["m", "w1", "w2", "A", "Z"]);
    });
    test("a worktree swaps with its sibling inside the group", () => {
      expect(after(t, moveAction(t, { kind: "space", id: "w2" }, -1))).toEqual(["A", "m", "w2", "w1", "Z"]);
      expect(after(t, moveAction(t, { kind: "space", id: "w1" }, 1))).toEqual(["A", "m", "w2", "w1", "Z"]);
      expect(moveAction(t, { kind: "space", id: "w1" }, -1)).toBeNull();
      expect(moveAction(t, { kind: "space", id: "w2" }, 1)).toBeNull();
    });
    test("an outside space steps over the whole group", () => {
      expect(after(t, moveAction(t, { kind: "space", id: "A" }, 1))).toEqual(["m", "w1", "w2", "A", "Z"]);
      expect(after(t, moveAction(t, { kind: "space", id: "Z" }, -1))).toEqual(["A", "Z", "m", "w1", "w2"]);
    });
    test("does not cross into another machine's block", () => {
      const sp = [space("a"), space("b", { machine: "box" })];
      expect(moveAction(buildTree({ spaces: sp }), { kind: "space", id: "a" }, 1)).toBeNull();
    });
  });
  test("sub-spaces swap with their own sub-spaces along", () => {
    // drift > [lsw > dr], [scale > idp], graf; dr and idp hang under lsw and scale.
    const order = ["drift", "lsw", "dr", "scale", "idp", "graf", "dots"];
    const g = { drift: gitInfo("/d/.git", false), lsw: gitInfo("/d/.git", true), scale: gitInfo("/d/.git", true), graf: gitInfo("/d/.git", true) };
    const t = buildTree({ spaces: order.map((id) => space(id)), git: g, parents: { dr: "lsw", idp: "scale" } });
    expect(t.map((s) => s.depth)).toEqual([0, 1, 2, 1, 2, 1, 0]);
    expect(after(t, moveAction(t, { kind: "space", id: "lsw" }, 1))).toEqual(["drift", "scale", "idp", "lsw", "dr", "graf", "dots"]);
    expect(after(t, moveAction(t, { kind: "space", id: "scale" }, -1))).toEqual(["drift", "scale", "idp", "lsw", "dr", "graf", "dots"]);
    expect(after(t, moveAction(t, { kind: "space", id: "graf" }, -1))).toEqual(["drift", "lsw", "dr", "graf", "scale", "idp", "dots"]);
    expect(moveAction(t, { kind: "space", id: "dr" }, 1)).toBeNull();
  });
});

describe("group slots", () => {
  const meta = {
    v: 1,
    groups: [{ id: "w", name: "work", machine: null }, { id: "p", name: "personal", machine: null }],
    spaces: { api: { group: "w" }, web: { group: "w" }, p1: { group: "p" }, p2: { group: "p" }, p3: { group: "p" } },
  };
  const tree = buildTree({ spaces: ["api", "web", "p1", "p2", "p3", "rest"].map((id) => space(id)) });
  const numbered = (opts) => {
    const shown = withGroupHeaders(tree, meta, opts);
    const gone = new Set(tree.filter((n) => !shown.some((x) => x.id === n.id)).map((n) => n.id));
    return { shown, nums: obj(jumpNumbers(shown, gone)), gone };
  };
  test("Collapsed group takes one slot", () => {
    const { shown, nums } = numbered({ collapsed: new Set(["p"]) });
    expect(nums).toEqual({ api: "1", web: "2", "group:p": "3", rest: "4" });
    expect(spaceForJump(shown, [], 3)).toEqual({ kind: "group", id: "p" });
    expect(spaceForJump(shown, [], 4)).toBe("rest");
  });
  test("open groups and Ungrouped take no slot", () => {
    const { nums } = numbered({});
    expect(nums).toEqual({ api: "1", web: "2", p1: "3", p2: "4", p3: "5", rest: "6" });
  });
  test("a peeked group is open: its spaces take the numbers", () => {
    const { nums } = numbered({ collapsed: new Set(["p"]), peeked: "p" });
    expect(nums).toEqual({ api: "1", web: "2", p1: "3", p2: "4", p3: "5", rest: "6" });
  });
  test("a minimized group takes no slot", () => {
    const m = { ...meta, groups: [meta.groups[0], { ...meta.groups[1], minimized: true }] };
    const shown = foldMinimizedGroups(withGroupHeaders(tree, m, { collapsed: new Set(["p"]) }));
    const gone = new Set(tree.filter((n) => !shown.some((x) => x.id === n.id)).map((n) => n.id));
    expect(obj(jumpNumbers(shown, gone))).toEqual({ api: "1", web: "2", rest: "3" });
  });
  test("without groups nothing changes", () => {
    expect(spaceForJump(tree, [], 1)).toBe("api");
  });
});
