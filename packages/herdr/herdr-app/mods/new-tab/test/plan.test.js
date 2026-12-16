import { describe, expect, test } from "bun:test";
import { newTabFolder, newTabPlan } from "../plan.js";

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
