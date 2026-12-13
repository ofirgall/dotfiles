import { test, expect } from "bun:test";
import { config, task, titleClean, format, programOf, pickPane, tabName, titleName, eligible, icon } from "../naming.js";

const c = config();

test("format: shells, ignored tools, name-only programs, aliases", () => {
  expect(format("", "", "", c)).toBe("zsh");
  expect(format("bash", "bash", "", c)).toBe("bash");
  expect(format("ls", "ls -la", "", c)).toBe("zsh");
  expect(format("nvim", "nvim foo.rs", "", c)).toBe("nvim");
  expect(format("psql", "psql -h db", "", c)).toBe("psql");
  expect(format("psql", "psql -h db", "", config({ SHOW_PROGRAM_ARGS: true }))).toBe("psql -h db");
  expect(format("lazygit", "", "", config({ PROGRAM_ALIASES: { lazygit: "lg" } }))).toBe("lg");
  expect(format("ipython3", "", "", c)).toBe("ipython3");
  expect(format("/opt/ipython3", "", "", c)).toBe("ipython3");
});

test("format: HIDE_SHELL empties shell labels only", () => {
  const h = config({ HIDE_SHELL: true });
  expect(format("", "", "", h)).toBe("");
  expect(format("cat", "", "", h)).toBe("");
  expect(format("nvim", "", "", h)).toBe("nvim");
});

test("format: truncation by codepoint, titles at a word boundary", () => {
  expect(format("averyveryverylongprogramname", "", "", c)).toBe("averyveryverylongpro");
  const capped = config({ MAX_TITLE_LEN: 28 });
  expect(format("claude", "", "Investigate the flaky parser test in CI", capped)).toBe("Investigate the flaky");
  expect(format("claude", "", "Überprüfungüberprüfungüberprüfung", capped)).toBe("Überprüfungüberprüfungüberpr");
  expect(format("x", "", "a\tb  c", c)).toBe("a b c");
});

test("format: icons when enabled, never on shells", () => {
  const i = config({ ICONS_ENABLED: true });
  expect(format("claude", "", "", i)).toBe(`${icon("claude", i)} claude`);
  expect(format("", "", "", i)).toBe("zsh");
  expect(format("rg", "", "", config({ ICONS_ENABLED: true, ICON_STYLE: "icon" }))).toBe("rg");
  expect(format("rg", "", "", i)).toBe("? rg");
});

test("task strips spinner glyphs, controls and brands", () => {
  expect(task("⠂ Fix the parser ", "claude", c)).toBe("Fix the parser");
  expect(task("✳  Fix\tthe   parser", "claude", c)).toBe("Fix the parser");
  expect(task("π ⠋ Fix the parser", "pi", c)).toBe("Fix the parser");
  expect(task("π: x", "omp", c)).toBe("x");
  expect(task("πa thing", "pi", c)).toBe("πa thing");
});

test("titleClean refuses agent names, numbers, the directory and its path", () => {
  expect(titleClean("Claude Code", "api", "claude", c)).toBe("");
  expect(titleClean("claude", "api", "claude", c)).toBe("");
  expect(titleClean("42", "api", "claude", c)).toBe("");
  expect(titleClean("api", "api", "claude", c)).toBe("");
  expect(titleClean("dev/api/", "api", "claude", c)).toBe("");
  expect(titleClean("config", ".config", "claude", c)).toBe("");
  expect(titleClean("Fix build for services/api", "api", "claude", c)).toBe("Fix build for services/api");
  expect(titleClean("New Session", "api", "codex", c)).toBe("");
});

test("programOf takes argv[0] without a login dash or path", () => {
  expect(programOf({ argv: ["-zsh"], name: "zsh" })).toBe("zsh");
  expect(programOf({ argv: ["/usr/bin/nvim", "x"], name: "nvim" })).toBe("nvim");
  expect(programOf({ argv: [], name: "node" })).toBe("node");
  expect(programOf(null)).toBe("");
});

test("tabName: agent task, program fallback, wrapper unwrap, unknown", () => {
  expect(tabName({ agent: "claude", title: "✳ Squash merge command", dir: "/r/api", fg: { argv: ["claude"] } }, c)).toBe("Squash merge command");
  expect(tabName({ agent: "claude", title: "✳ Claude Code", dir: "/r/api", fg: { argv: ["claude"] } }, c)).toBe("claude");
  expect(tabName({ agent: "codex", title: "", dir: "/r", fg: { argv: ["node", "/x/codex.js"] } }, c)).toBe("codex");
  // No title yet: Herdr shows the terminal address, which is not a task; kv --ai wraps the agent.
  expect(tabName({ agent: "claude", title: "t4h", terminal: "t4h", dir: "/r", fg: { argv: ["kv", "--ai", "--"] } }, c)).toBe("claude");
  expect(tabName({ agent: "claude", title: "✳ Fix tabs", terminal: "t4h", dir: "/r", fg: { argv: ["kv", "--ai", "--"] } }, c)).toBe("Fix tabs");
  expect(tabName({ agent: "", title: "", dir: "/r", fg: { argv: ["node", "server.js"] } }, c)).toBe("node");
  expect(tabName({ agent: "", title: "x", dir: "/r", fg: null }, c)).toBeNull();
  expect(tabName({ agent: "", title: "x", dir: "/r", fg: { argv: ["-zsh"] } }, c)).toBe("zsh");
});

test("pickPane: focused agent, busy agent, any agent, focused, sole", () => {
  const a = { terminal: "t1", program: { agent: true }, status: "idle" };
  const busy = { terminal: "t2", program: { agent: true }, status: "working" };
  const sh = { terminal: "t3", program: { agent: false } };
  expect(pickPane([{ ...a, focused: true }, busy])).toEqual({ ...a, focused: true });
  expect(pickPane([{ ...sh, focused: true }, busy])).toBe(busy);
  expect(pickPane([{ ...sh, focused: true }, a])).toBe(a);
  expect(pickPane([{ ...sh, focused: true }, sh])).toEqual({ ...sh, focused: true });
  expect(pickPane([a])).toBe(a);
  expect(pickPane([a, sh])).toBe(a);
  expect(pickPane([sh, { ...sh, terminal: "t4" }])).toBeNull();
  expect(pickPane([{ terminal: null, mod: "m" }])).toBeNull();
});

test("eligible: adopt, own, opt out on a hand rename, re-adopt on clear or reset", () => {
  expect(eligible(undefined, { name: "2", named: false }).ok).toBe(true);
  expect(eligible(undefined, { name: "api", named: true })).toEqual({ ok: false, state: { enabled: false, auto: "" } });
  const owned = { enabled: true, auto: "nvim" };
  expect(eligible(owned, { name: "nvim", named: true }).ok).toBe(true);
  expect(eligible(owned, { name: "mine", named: true })).toEqual({ ok: false, state: { enabled: false, auto: "" } });
  const out = { enabled: false, auto: "" };
  expect(eligible(out, { name: "mine", named: true }).ok).toBe(false);
  expect(eligible(out, { name: "3", named: false }).ok).toBe(true);
  expect(eligible(out, { name: "mine", named: true }, true).ok).toBe(true);
  expect(eligible({ enabled: true, auto: "" }, { name: "4", named: false }).ok).toBe(true);
});

test("titleName: an agent's task title, else null", () => {
  expect(titleName({ agent: "claude", title: "Live Sess Wiki", terminal: "t28", dir: "/r/live-sess-wiki", fg: { argv: ["kv"] } }, c)).toBe("Live Sess Wiki");
  expect(titleName({ agent: "claude", title: "t28", terminal: "t28", dir: "/r", fg: { argv: ["kv"] } }, c)).toBeNull();
  expect(titleName({ agent: "claude", title: "✳ Claude Code", dir: "/r", fg: { argv: ["claude"] } }, c)).toBeNull();
  expect(titleName({ agent: "", title: "vim notes.md", dir: "/r", fg: { argv: ["vim"] } }, c)).toBeNull();
});

test("format: a task title is not cut", () => {
  const long = "Live-session-exploration-wiki-source OpenSpec apply";
  expect(format("claude", "", long, c)).toBe(long);
  expect(format("claude", "", long, config({ MAX_TITLE_LEN: 28 }))).toBe("Live-session-exploration-wik");
});
