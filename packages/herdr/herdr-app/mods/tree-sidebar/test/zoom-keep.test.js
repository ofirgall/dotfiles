import { test, expect } from "bun:test";
import { agentClick } from "../zoom-keep.js";

const agent = { address: "t1", pane: "p1", tab: "tb" };
// a group (terminal p1 + web pane w) with the web pane zoomed inside it
const layout = (zoomed) => ({
  root: { id: "tb", kind: "row", children: [{ id: "g", kind: "row", children: [{ id: "p1", kind: "pane" }, { id: "w", kind: "pane" }] }, { id: "p2", kind: "pane" }] },
  zoomed,
});

test("from another tab, a zoom that hides the agent is kept", () => {
  expect(agentClick(agent, "other", layout("w"))).toEqual(["tab.select", { id: "tb" }]);
});

test("a zoom that shows the agent, or no zoom, focuses it", () => {
  expect(agentClick(agent, "other", layout("g"))).toEqual(["agent.focus", { terminal: "t1" }]);
  expect(agentClick(agent, "other", layout("p1"))).toEqual(["agent.focus", { terminal: "t1" }]);
  expect(agentClick(agent, "other", layout(null))).toEqual(["agent.focus", { terminal: "t1" }]);
});

test("from its own tab the agent is focused, widening the zoom", () => {
  expect(agentClick(agent, "tb", layout("w"))).toEqual(["agent.focus", { terminal: "t1" }]);
});

test("an agent without a pane or tab, or an unknown layout, focuses as before", () => {
  expect(agentClick({ address: "t9" }, "other", layout("w"))).toEqual(["agent.focus", { terminal: "t9" }]);
  expect(agentClick(agent, "other", null)).toEqual(["agent.focus", { terminal: "t1" }]);
});
