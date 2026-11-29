import { test, expect } from "bun:test";
import { alpha, initial, agentText, age, cardGroups, statusSummary } from "../cards-model.js";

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
