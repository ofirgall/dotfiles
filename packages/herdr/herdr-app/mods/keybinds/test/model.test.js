import { test, expect } from "bun:test";
import { group, fold, chords, label, sectionOf, normalize } from "../model.js";

const g = (keys, action, section = "global") => ({ section, keys, action });

test("sections by command", () => {
  expect(sectionOf(g("ctrl-1", "tree-sidebar.agent-1"))).toBe("sidebar");
  expect(sectionOf(g("alt-t", "tab.new"))).toBe("tabs");
  expect(sectionOf(g("ctrl-h", "nvim-aware.left"))).toBe("panes");
  expect(sectionOf(g("alt-a", "nvim-aware.sidekick_minimize"))).toBe("general");
  expect(sectionOf(g("cmd-c", "terminal.copy", "terminal"))).toBe("general");
  expect(sectionOf(g("cmd-n", "space.new", "terminal"))).toBe("general");
});

test("digit runs fold into one row", () => {
  const rows = fold([1, 2, 3, 4].map((d) => g(`cmd-${d}`, `tab.select:${d}`)));
  expect(rows).toEqual([g("cmd-1…4", "tab.select:1…4")]);
});

test("short runs and mismatched digits stay", () => {
  expect(fold([g("cmd-1", "tab.select:1"), g("cmd-2", "tab.select:2")])).toHaveLength(2);
  expect(fold([g("ctrl-alt-0", "tree-sidebar.space-0"), g("f2", "tab.rename")])).toHaveLength(2);
});

test("filter matches keys and labels", () => {
  const all = [g("alt-t", "tab.new"), g("alt-shift-h", "pane.go:left")];
  expect(group(all, "go left").panes).toHaveLength(1);
  expect(group(all, "go left").tabs).toHaveLength(0);
  expect(group(all, "alt-t").tabs).toHaveLength(1);
});

test("same command rows sit together", () => {
  const out = group([g("a", "pane.go:left"), g("b", "pane.zoom"), g("c", "pane.go:right")]).panes;
  expect(out.map((b) => b.keys)).toEqual(["a", "c", "b"]);
});

test("chords and labels", () => {
  expect(chords("ctrl-b shift-h")).toEqual(["⌃B", "⇧H"]);
  expect(chords("cmd--")).toEqual(["⌘-"]);
  expect(chords("alt-f1")).toEqual(["⌥F1"]);
  expect(label("pane.go:left")).toBe("Go left");
  expect(label("tree-sidebar.agent-1…9")).toBe("Agent 1…9");
  expect(label("space.next")).toBe("Space next");
  expect(label("send:\u001bb")).toBe("Word left");
});

test("object bindings read as commands", () => {
  expect(normalize(g("alt-<", '{"command":"tab.move","args":{"by":-1}}')).action).toBe("tab.move:-1");
  expect(normalize(g("alt-shift-w", '{"command":"tab.close","args":{"confirmed":true}}')).action).toBe("tab.close");
  expect(group([g("alt-<", '{"command":"tab.move","args":{"by":-1}}')]).tabs[0].action).toBe("tab.move:-1");
});

test("same action merges its keys", () => {
  const out = group([g("cmd-p", "mod.open:picker"), g("ctrl-b w", "mod.open:picker")]).general;
  expect(out).toHaveLength(1);
  expect(out[0].alts).toEqual(["cmd-p", "ctrl-b w"]);
});
