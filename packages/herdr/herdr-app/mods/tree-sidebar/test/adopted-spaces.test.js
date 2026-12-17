import { test, expect } from "bun:test";
import { applyNesting, clearCommands, freshMarks, isFreshCard, nestingRequests, withMachines } from "../adopted-spaces.js";

const sp = (id, extra = {}) => ({ id, folder: `/w/${id}`, tabs: [], ...extra });
const term = (address, labels, extra = {}) => ({ address, labels, ...extra });

test("fresh by label: the space carrying herdr.fresh is a new card", () => {
  const marks = freshMarks([term("t1", { "herdr.space": "w8", "herdr.fresh": "phone" }), term("t2", { "herdr.space": "s1" })]);
  expect(isFreshCard(sp("w8"), new Set(), marks)).toBe(true);
  expect(isFreshCard(sp("s1"), new Set(), marks)).toBe(false);
});

test("an empty mark is not new", () => {
  const marks = freshMarks([term("t1", { "herdr.space": "w8", "herdr.fresh": "" })]);
  expect(isFreshCard(sp("w8"), new Set(), marks)).toBe(false);
});

test("fresh by ez folder", () => {
  expect(isFreshCard(sp("s1", { folder: "/repo/ez" }), new Set(["/repo/ez"]), {})).toBe(true);
  expect(isFreshCard(sp("s2"), new Set(["/repo/ez"]), {})).toBe(false);
});

test("clears on select only: nothing for another active space, every marked terminal for the active one", () => {
  const marks = freshMarks([
    term("t1", { "herdr.space": "w8", "herdr.fresh": "phone" }),
    term("t2", { "herdr.space": "w8", "herdr.fresh": "phone" }),
    term("t3", { "herdr.space": "w7", "herdr.fresh": "phone" }),
  ]);
  expect(clearCommands(marks, "s1")).toEqual([]);
  expect(clearCommands(marks, null)).toEqual([]);
  expect(clearCommands(marks, "w8")).toEqual([["label", "t1", "herdr.fresh="], ["label", "t2", "herdr.fresh="]]);
});

test("remote machine: key is <machine>/<id>, address <machine>/<t>, machine taken from the address", () => {
  const terms = [term("devbox/t5", { "herdr.space": "w9", "herdr.fresh": "phone" })];
  expect(withMachines(terms)[0].machine).toBe("devbox");
  const marks = freshMarks(terms);
  expect(isFreshCard(sp("devbox/w9"), new Set(), marks)).toBe(true);
  expect(isFreshCard(sp("w9"), new Set(), marks)).toBe(false);
  expect(clearCommands(marks, "devbox/w9")).toEqual([["label", "devbox/t5", "herdr.fresh="]]);
});

test("nesting: a request for a space with no meta entry, remote ids qualified", () => {
  const spaces = [sp("s1"), sp("w9")];
  const terms = [term("t1", { "herdr.space": "w9", "herdr.space.parent": "s1" })];
  expect(nestingRequests({ v: 1, spaces: {} }, spaces, terms)).toEqual([{ id: "w9", parent: "s1" }]);
  const remote = [sp("devbox/s1", { machine: "devbox" }), sp("devbox/w9", { machine: "devbox" })];
  const rt = [term("devbox/t1", { "herdr.space": "w9", "herdr.space.parent": "s1" })];
  expect(nestingRequests(null, remote, rt)).toEqual([{ id: "devbox/w9", parent: "devbox/s1" }]);
});

test("nesting: a space with an entry is left alone; a missing parent is ignored", () => {
  const spaces = [sp("s1"), sp("w9")];
  const terms = [term("t1", { "herdr.space": "w9", "herdr.space.parent": "s1" })];
  expect(nestingRequests({ v: 1, spaces: { w9: { root: true } } }, spaces, terms)).toEqual([]);
  expect(nestingRequests(null, [sp("w9")], terms)).toEqual([]);
});

test("applyNesting writes once: the user's entry wins, a second write is skipped", () => {
  const first = applyNesting({ v: 1, spaces: {} }, { id: "w9", parent: "s1" });
  expect(first.spaces.w9.parent).toBe("s1");
  expect(applyNesting(first, { id: "w9", parent: "s1" })).toBeUndefined();
  expect(applyNesting({ v: 1, spaces: { w9: { root: true } } }, { id: "w9", parent: "s1" })).toBeUndefined();
  const wt = applyNesting(null, { id: "w9", parent: "s1", folder: "/r/wt" });
  expect(wt.spaces.w9).toEqual({ parent: "s1", folder: "/r/wt" });
});
