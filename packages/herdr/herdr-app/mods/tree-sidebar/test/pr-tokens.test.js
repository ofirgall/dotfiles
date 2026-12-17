import { test, expect } from "bun:test";
import { prSectionColors, prSectionColor } from "../pr-tokens.js";
import { prTokens } from "../agent-model/pull-requests.js";

test("tokens take the pr section's colors: its hex, else its theme default", () => {
  const root = { children: [{ id: "a" }, { children: [{ content: { mod: "pull-requests", props: { colors: { queued: "#f8921a", id: "bad" } } } }] }] };
  const colors = prSectionColors(root);
  const t = { ansi11: "#aaaaaa", dim: "#555555" };
  const queued = prTokens({ number: 1, queued: "QUEUED" });
  expect(prSectionColor(colors, queued[0].color, t)).toBe("#f8921a");
  expect(prSectionColor(colors, queued[1].color, t)).toBe("#555555");
  expect(prSectionColors({ children: [{ id: "a" }] })).toBe(null);
});
