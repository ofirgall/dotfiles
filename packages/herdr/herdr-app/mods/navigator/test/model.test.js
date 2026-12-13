import { test, expect } from "bun:test";
import { buildEntries, rank, fuzzyScore, parseQuery, remember, previousSpace, rootDirs, findArgs, cycleFilter, toggleMark } from "../model.js";

const spaces = [
  { id: "s1", name: "drift", folder: "/h/work/drift", machine: null, branch: "main", active: false, status: "idle", tabs: [{}, {}] },
  { id: "s2", name: "dotfiles", folder: "/h/dotfiles", machine: null, branch: null, active: true, status: null, tabs: [{}] },
];
const agents = [
  { address: "t7", space: "s1", space_name: "drift", tab_name: "review", status: "blocked", app: "claude-code", program: { name: "Claude Code" }, title: "Fix it", pane_name: null, focused: false },
];
const entries = () => buildEntries({ spaces, agents, zoxide: ["/h/dotfiles", "/h/notes"], roots: ["/h/notes", "/h/work/herdr"], home: "/h" });

test("entries map each source to its app command, reusing open spaces", () => {
  const e = entries();
  expect(e.map((x) => x.key)).toEqual([
    "workspace:s1", "workspace:s2", "agent:t7", "zoxide:/h/dotfiles", "zoxide:/h/notes", "root:/h/work/herdr",
  ]);
  expect(e[0].action).toEqual(["space.select", { id: "s1" }]);
  expect(e[2].action).toEqual(["agent.focus", { terminal: "t7" }]);
  expect(e[3].action).toEqual(["space.select", { id: "s2" }]);
  expect(e[4].action).toEqual(["space.new", { folder: "/h/notes", machine: "" }]);
  expect(e[4].subtitle).toBe("~/notes");
});

test("fuzzy prefers word starts and runs, rejects non-subsequences", () => {
  expect(fuzzyScore("dotfiles", "xyz")).toBeNull();
  expect(fuzzyScore("dotfiles", "dot")).toBeGreaterThan(fuzzyScore("dotfiles", "dfs"));
  expect(fuzzyScore("herdr-app", "app")).toBeGreaterThan(fuzzyScore("happy-paper", "app") - 1);
  expect(fuzzyScore("anything", "")).toBe(0);
});

test("structured queries", () => {
  expect(parseQuery("!claude @idle /dot foo")).toEqual({ terms: ["foo"], agent: ["claude"], at: ["idle"], path: ["dot"] });
  expect(rank(entries(), "!claude").map((e) => e.key)).toEqual(["agent:t7"]);
  expect(rank(entries(), "@blocked").map((e) => e.key)).toEqual(["agent:t7"]);
  expect(rank(entries(), "@").every((e) => e.source === "agent")).toBe(true);
  expect(rank(entries(), "/work").map((e) => e.key)).toEqual(["workspace:s1", "agent:t7", "root:/h/work/herdr"]);
});

test("a search ranks matches; source order breaks ties", () => {
  expect(rank(entries(), "dot")[0].key).toBe("workspace:s2");
  expect(rank(entries(), "herdr")[0].key).toBe("root:/h/work/herdr");
  expect(rank(entries(), "zzz")).toEqual([]);
  expect(rank(entries(), "", { filter: "zoxide" }).map((e) => e.source)).toEqual(["zoxide", "zoxide"]);
});

test("the blank view puts the previous space, then marks first", () => {
  const r = rank(entries(), "", { previous: "s1", marks: ["root:/h/work/herdr"] });
  expect(r.slice(0, 3).map((e) => e.key)).toEqual(["workspace:s1", "root:/h/work/herdr", "workspace:s2"]);
});

test("jump-back history", () => {
  let h = remember([], "s1");
  h = remember(h, "s2");
  expect(h).toEqual(["s2", "s1"]);
  expect(remember(h, "s2")).toBe(h);
  expect(previousSpace(h, spaces)).toBe("s1");
  expect(previousSpace(["s2", "gone"], spaces)).toBeNull();
});

test("roots come from find's marker list, skipping hidden folders", () => {
  expect(rootDirs("/w/a/.git\n/w/a/package.json\n/w/.cache/x/.git\n/w/b/c/Cargo.toml\n")).toEqual(["/w/a", "/w/b/c"]);
  expect(findArgs({ path: "~/w", max_depth: 3 }, "/h")).toEqual(["/h/w", "-maxdepth", "3", "(", "-name", ".git", "-o", "-name", "package.json", "-o", "-name", "Cargo.toml", ")"]);
});

test("filters cycle and marks toggle", () => {
  expect(cycleFilter(null)).toBe("workspace");
  expect(cycleFilter("root")).toBeNull();
  expect(cycleFilter(null, -1)).toBe("root");
  expect(toggleMark(["a"], "a")).toEqual([]);
  expect(toggleMark([], "a")).toEqual(["a"]);
});
