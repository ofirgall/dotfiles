import { describe, expect, test } from "bun:test";
import { normalizeGlyphMap } from "../glyphs.js";
import { finishRow, resolveAgentRow, resolveSpaceRow, stripTabNumber, stripTabPrefix } from "../tokens.js";

const theme = { working: "#fa0", blocked: "#f00", done: "#00f", idle: "#0f0", unknown: "#999" };
const colors = { index: "#i1", index_focused: "#i2", tab: "#t1", tab_focused: "#t2", agent_index: "#a1", agent_index_focused: "#a2" };
const glyphs = normalizeGlyphMap({ working: ["a", "b", "c"] });

const space = (over = {}) => ({ name: "repo", jump: "3", branch: "main", git: { ahead: 2, behind: 1 }, status: "idle",
  showStatus: true, focused: false, suppressGit: false, glyphs, colors, theme, ...over });
const agent = (over = {}) => ({ tabName: "2| server", tabPosition: 2, agentNumber: 4, status: "working", focused: false,
  workspace: "repo", title: "t", paneName: "p", app: "claude", glyphs, colors, theme, ...over });
const texts = (segs) => segs.map((s) => s.text).join("");

describe("stripTabNumber", () => {
  const cases = [
    ["1| zsh", 1, "zsh"], ["[1] build", 1, "build"], ["(1) x", 1, "x"], ["1. x", 1, "x"],
    ["1 ▏ x", 1, "▏ x"], ["12| x", 12, "x"], ["2024 report", 1, "2024 report"],
    ["2d plan", 2, "2d plan"], ["3| zsh", 1, "3| zsh"], ["1|| x", 1, "1|| x"], ["1| ", 1, "1| "],
    ["1| 修复\u{1f642} title", 1, "修复\u{1f642} title"], ["2 server", 2, "server"], ["1|name", 1, "1|name"],
  ];
  for (const [label, pos, want] of cases) test(JSON.stringify(label), () => expect(stripTabNumber(label, pos)).toBe(want));
});

describe("stripTabPrefix", () => {
  const tpl = (s) => { const i = s.indexOf("{}"); return { before: s.slice(0, i), after: s.slice(i + 2) }; };
  test("exact prefix only", () => {
    expect(stripTabPrefix("2| zsh", 2, tpl("{}| "))).toBe("zsh");
    expect(stripTabPrefix("2    \u{f0142} │ zsh", 2, tpl("{}    \u{f0142} │ "))).toBe("zsh");
    expect(stripTabPrefix("1| zsh", 1, tpl("[{}] "))).toBe("1| zsh");
    expect(stripTabPrefix("2| zsh", 1, tpl("{}| "))).toBe("2| zsh");
    expect(stripTabPrefix("2| ", 2, tpl("{}| "))).toBe("2| ");
  });
});

describe("finishRow", () => {
  const sp = { kind: "spacer" }, tx = { kind: "text" };
  test("keeps one spacer", () => {
    const row = finishRow([tx, sp, tx, sp, tx]);
    expect(row.filter((s) => s.kind === "spacer").length).toBe(1);
    expect(row.length).toBe(4);
  });
  test("drops spacer-only and empty rows", () => {
    expect(finishRow([sp, sp])).toBeNull();
    expect(finishRow([])).toBeNull();
  });
});

describe("resolveSpaceRow", () => {
  test("index and name are joined by a single space, no dot", () => {
    const segs = resolveSpaceRow(["index", "name"], space());
    expect(texts(segs)).toBe("3 repo");
    expect(texts(segs)).not.toContain("·");
  });
  test("index format", () => {
    expect(texts(resolveSpaceRow([{ token: "index", format: "[{}]" }], space()))).toBe("[3]");
  });
  test("invalid index format falls back to {} and warns", () => {
    const warnings = [];
    const segs = resolveSpaceRow([{ token: "index", format: "oops" }], space({ warn: (w) => warnings.push(w) }));
    expect(texts(segs)).toBe("3");
    expect(warnings.length).toBe(1);
  });
  test("index skipped without a jump number; row can vanish", () => {
    expect(resolveSpaceRow(["index"], space({ jump: null }))).toBeNull();
    expect(texts(resolveSpaceRow(["index", "name"], space({ jump: null })))).toBe("repo");
  });
  test("spacer pushes status right and takes no gap", () => {
    const segs = resolveSpaceRow(["name", "spacer", "status"], space());
    expect(segs.map((s) => s.kind)).toEqual(["text", "spacer", "status"]);
  });
  test("spacer-only row dropped", () => {
    expect(resolveSpaceRow(["spacer"], space())).toBeNull();
    expect(resolveSpaceRow(["spacer", "branch"], space({ branch: null }))).toBeNull();
  });
  test("status token: glyph, frames, theme color", () => {
    const [s] = resolveSpaceRow(["status"], space({ status: "working" }));
    expect(s.kind).toBe("status");
    expect(s.text).toBe("a");
    expect(s.frames).toEqual(["a", "b", "c"]);
    expect(s.color).toBe("#fa0");
    const [i] = resolveSpaceRow(["status"], space({ status: "idle" }));
    expect(i.frames).toBeNull();
    expect(i.text).toBe("○");
  });
  test("showStatus false hides status and state_text", () => {
    expect(texts(resolveSpaceRow(["status", "state_text", "name"], space({ showStatus: false })))).toBe("repo");
  });
  test("state_text and alias state_icon", () => {
    expect(texts(resolveSpaceRow(["state_text"], space({ status: "blocked" })))).toBe("blocked");
    expect(resolveSpaceRow(["state_icon"], space())[0].kind).toBe("status");
  });
  test("git tokens", () => {
    expect(texts(resolveSpaceRow(["branch", "git_status"], space({ branch: "dev" })))).toBe("dev ↑2 ↓1");
    expect(texts(resolveSpaceRow(["git_status"], space({ git: { ahead: 0, behind: 3 } })))).toBe("↓3");
    expect(resolveSpaceRow(["git_status"], space({ git: { ahead: 0, behind: 0 } }))).toBeNull();
    expect(resolveSpaceRow(["branch", "git_status"], space({ suppressGit: true }))).toBeNull();
  });
  test("colors: token own color wins, default from props, focused", () => {
    expect(resolveSpaceRow(["index"], space())[0].color).toBe("#i1");
    expect(resolveSpaceRow(["index"], space({ focused: true }))[0].color).toBe("#i2");
    expect(resolveSpaceRow([{ token: "index", fg: "#ff8800" }], space())[0].color).toBe("#ff8800");
    expect(resolveSpaceRow(["name"], space())[0].color).toBeNull();
  });
  test("bold, dim and focused overlay", () => {
    const row = [{ token: "name", fg: "#111", dim: true, focused: { fg: "#222", bold: true, dim: false } }];
    const plain = resolveSpaceRow(row, space())[0];
    expect([plain.color, plain.bold, plain.dim]).toEqual(["#111", false, true]);
    const f = resolveSpaceRow(row, space({ focused: true }))[0];
    expect([f.color, f.bold, f.dim]).toEqual(["#222", true, false]);
  });
  test("unknown token skipped with warning", () => {
    const warnings = [];
    expect(texts(resolveSpaceRow(["bogus", "name"], space({ warn: (w) => warnings.push(w) })))).toBe("repo");
    expect(warnings.length).toBe(1);
  });
  test("built-in tokens take links by their own name", () => {
    const segs = resolveSpaceRow(["name", "branch"], space({ branch: "feat-x", links: { branch: "https://x/b" } }));
    const branch = segs.find((s) => s.token === "branch");
    expect(branch.link).toBe("https://x/b");
    expect(segs.find((s) => s.token === "name").link).toBe(null);
  });

  test("custom token with link", () => {
    const segs = resolveSpaceRow(["$pr"], space({ labels: { pr: "#12" }, links: [["pr", "https://x/12"]] }));
    expect(segs[0].text).toBe("#12");
    expect(segs[0].link).toBe("https://x/12");
    expect(resolveSpaceRow(["$pr"], space())).toBeNull();
  });
});

describe("resolveAgentRow", () => {
  test("tab_stripped strips the tab's own number", () => {
    expect(texts(resolveAgentRow(["tab_stripped"], agent()))).toBe("server");
    expect(texts(resolveAgentRow(["tab"], agent()))).toBe("2| server");
  });
  test("tab_stripped prefix overrides the built-in rule", () => {
    const r = (prefix, tabName, tabPosition) => texts(resolveAgentRow([{ token: "tab_stripped", prefix }], agent({ tabName, tabPosition })));
    expect(r("{}| ", "2| zsh", 2)).toBe("zsh");
    expect(r("[{}] ", "1| zsh", 1)).toBe("1| zsh");
    expect(r("{}| ", "2| zsh", 1)).toBe("2| zsh");
    expect(r("{}| ", "2| ", 2)).toBe("2| ");
  });
  test("invalid prefix falls back to built-in rule with a warning", () => {
    const warnings = [];
    const segs = resolveAgentRow([{ token: "tab_stripped", prefix: "x" }], agent({ warn: (w) => warnings.push(w) }));
    expect(texts(segs)).toBe("server");
    expect(warnings.length).toBe(1);
  });
  test("tab_stripped without a position leaves the label", () => {
    expect(texts(resolveAgentRow(["tab_stripped"], agent({ tabPosition: null })))).toBe("2| server");
  });
  test("tab_stripped elided when tab is", () => {
    expect(resolveAgentRow(["tab", "tab_stripped"], agent({ tabName: null }))).toBeNull();
    expect(texts(resolveAgentRow(["tab", "tab_stripped", "workspace"], agent({ tabName: null })))).toBe("repo");
  });
  test("agent_index and agent_index_focused", () => {
    expect(texts(resolveAgentRow(["agent_index"], agent()))).toBe("4");
    expect(resolveAgentRow(["agent_index"], agent())[0].color).toBe("#a1");
    expect(resolveAgentRow(["agent_index"], agent({ focused: true }))[0].color).toBe("#a2");
    expect(resolveAgentRow(["agent_index_focused"], agent())).toBeNull();
    expect(texts(resolveAgentRow(["agent_index_focused", "workspace"], agent({ focused: true })))).toBe("4 repo");
  });
  test("focused tab color and bold", () => {
    const row = [{ token: "tab", focused: { bold: true } }];
    const f = resolveAgentRow(row, agent({ focused: true }))[0];
    expect(f.color).toBe("#t2");
    expect(f.bold).toBe(true);
    const n = resolveAgentRow(row, agent())[0];
    expect(n.color).toBe("#t1");
    expect(n.bold).toBe(false);
  });
  test("ofir agent row", () => {
    const row = [{ token: "agent_index", fg: "#714fb0", focused: { fg: "#c6a6ff", bold: true } }, "status", { token: "tab_stripped", prefix: "{}| " }];
    const segs = resolveAgentRow(row, agent());
    expect(texts(segs)).toBe("4 a server");
    expect(segs[0].color).toBe("#714fb0");
    expect(segs[2].frames).toEqual(["a", "b", "c"]);
    const f = resolveAgentRow(row, agent({ focused: true }));
    expect([f[0].color, f[0].bold]).toEqual(["#c6a6ff", true]);
  });
  test("title, pane, agent, state_text, alias terminal_title", () => {
    expect(texts(resolveAgentRow(["agent", "pane", "title", "state_text"], agent()))).toBe("claude p t working");
    expect(texts(resolveAgentRow(["terminal_title"], agent()))).toBe("t");
    expect(resolveAgentRow(["title"], agent({ title: "" }))).toBeNull();
  });
  test("spacer", () => {
    const segs = resolveAgentRow(["tab", "spacer", "status"], agent());
    expect(segs.map((s) => s.kind)).toEqual(["text", "spacer", "status"]);
  });
});

describe("default branch", () => {
  test("main and master are hidden unless showDefaultBranch", () => {
    expect(texts(resolveSpaceRow(["branch", "git_status"], space()))).toBe("↑2 ↓1");
    expect(resolveSpaceRow(["branch"], space({ branch: "master", git: null }))).toBeNull();
    expect(texts(resolveSpaceRow(["branch"], space({ showDefaultBranch: true })))).toBe("main");
    expect(texts(resolveSpaceRow(["branch"], space({ branch: "feature" })))).toBe("feature");
  });
});
