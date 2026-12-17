import { describe, expect, test } from "bun:test";
import { DEFAULTS, TEXT_SIZES, resolveProps, validateTemplate } from "../props.js";

const theme = { ansi3: "#aabb00", ansi4: "#0000ff", ansi5: "#ff00ff", ansi6: "#00ffff", ansi11: "#111111",
  ansi12: "#121212", ansi13: "#131313", ansi14: "#141414", dim: "#555555", working: "#fa0" };

describe("validateTemplate", () => {
  test("splits around {}", () => {
    expect(validateTemplate("[{}]", 16)).toEqual({ before: "[", after: "]" });
    expect(validateTemplate("{}", 16)).toEqual({ before: "", after: "" });
    expect(validateTemplate("{}| ", 32)).toEqual({ before: "", after: "| " });
  });
  test("rejects", () => {
    expect(validateTemplate("[]", 16)).toBeNull();
    expect(validateTemplate("{}{}", 16)).toBeNull();
    expect(validateTemplate("{ {}", 16)).toBeNull();
    expect(validateTemplate("{}}", 16)).toBeNull();
    expect(validateTemplate("a\n{}", 16)).toBeNull();
    expect(validateTemplate("x".repeat(15) + "{}", 16)).toBeNull();
    expect(validateTemplate(3, 16)).toBeNull();
  });
});

describe("resolveProps defaults", () => {
  const { cfg, warnings } = resolveProps({}, theme);
  test("matches DEFAULTS", () => {
    expect(warnings).toEqual([]);
    expect(cfg.space_rows).toEqual([[{ token: "status" }, { token: "name" }], [{ token: "branch" }, { token: "git_status" }]]);
    expect(cfg.agent_rows).toEqual([[{ token: "status" }, { token: "tab" }]]);
    expect(cfg.agent_children).toBe("expanded");
    expect(cfg.show_space_status).toBe(true);
    expect(cfg.show_default_branch).toBe(false);
    expect(cfg.row_gap).toBe(0);
    expect(cfg.group_gap).toBeNull();
    expect(cfg.compact_tree).toBe(true);
    expect(cfg.tree_worktrees).toEqual(DEFAULTS.tree_worktrees);
    expect(cfg.connector_width).toBe(2);
    expect(cfg.highlight_from).toBe("row");
    expect(cfg.status_animation_ms).toBe(120);
    expect(cfg.glyph_font).toBe("JetBrainsMono Nerd Font");
    expect(cfg.token_link_click).toBe("click");
    expect(cfg.token_link_underline).toBe(true);
    expect(cfg.subagent_fold).toBe(10);
    expect(cfg.subagent_max_depth).toBe(6);
    expect(cfg.subagent_linger_ms).toBe(30000);
    expect(cfg.transcript_debounce_ms).toBe(250);
    expect(cfg.transcript_chunk_bytes).toBe(4194304);
    expect(cfg.status_glyphs.working).toEqual(["●"]);
  });
  test("theme derived colors", () => {
    expect(cfg.colors.index).toBe("#0000ff");
    expect(cfg.colors.index_focused).toBe("#121212");
    expect(cfg.colors.subagent).toBe("#aabb00a6");
    expect(cfg.colors.shell).toBe("#00ffffa6");
    expect(cfg.colors.shell_focused).toBe("#141414");
    expect(cfg.colors.connector).toBe("#555555");
  });
  test("missing theme gives null colors", () => {
    expect(resolveProps({}, {}).cfg.colors.index).toBeNull();
  });
  test("defaults are not shared", () => {
    cfg.space_rows[0].push({ token: "x" });
    expect(resolveProps({}, theme).cfg.space_rows[0].length).toBe(2);
  });
});

describe("resolveProps overrides (ofir.json shape)", () => {
  const raw = {
    space_rows: [[{ token: "index", format: "{}" }, "name", "branch", "git_status"]],
    agent_rows: [[{ token: "agent_index", fg: "#714fb0", focused: { fg: "#c6a6ff", bold: true } }, "status", { token: "tab_stripped", prefix: "{}| " }]],
    show_space_status: false, show_default_branch: true, row_gap: 1, subspace_row_gap: 1, row_gap_after_agents_only: true,
    tree_worktrees: { last: "╰─" }, tree_agents: { branch: "├╌", last: "╰╌", rail: "┆" },
    status_glyphs: { working: ["⠋", "⠙"], blocked: "" , unknown: " " }, status_animation_ms: 80,
    token_link_underline: false, colors: { index: "#4f72b0", shell: "#398492" },
  };
  const { cfg, warnings } = resolveProps(raw, theme);
  test("applies", () => {
    expect(warnings).toEqual([]);
    expect(cfg.space_rows[0][0]).toEqual({ token: "index", format: "{}" });
    expect(cfg.agent_rows[0][0]).toEqual({ token: "agent_index", fg: "#714fb0", focused: { fg: "#c6a6ff", bold: true } });
    expect(cfg.agent_rows[0][2]).toEqual({ token: "tab_stripped", prefix: "{}| " });
    expect(cfg.show_space_status).toBe(false);
    expect(cfg.show_default_branch).toBe(true);
    expect(cfg.row_gap).toBe(1);
    expect(cfg.tree_worktrees).toEqual({ branch: "├─", last: "╰─", rail: "│" });
    expect(cfg.tree_agents.rail).toBe("┆");
    expect(cfg.status_glyphs.working).toEqual(["⠋", "⠙"]);
    expect(cfg.status_glyphs.unknown).toEqual([" "]);
    expect(cfg.status_animation_ms).toBe(80);
    expect(cfg.token_link_underline).toBe(false);
    expect(cfg.colors.index).toBe("#4f72b0");
    expect(cfg.colors.shell).toBe("#398492");
    expect(cfg.colors.tab).toBe("#ff00ff");
  });
});

describe("resolveProps normalization and warnings", () => {
  test("flat list is one row", () => {
    const { cfg } = resolveProps({ space_rows: ["name", { token: "spacer" }, "status"] }, theme);
    expect(cfg.space_rows).toEqual([[{ token: "name" }, { token: "spacer" }, { token: "status" }]]);
  });
  test("invalid index format warns and is dropped", () => {
    const { cfg, warnings } = resolveProps({ space_rows: [[{ token: "index", format: "[]" }]] }, theme);
    expect(cfg.space_rows[0][0]).toEqual({ token: "index" });
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain("{}");
  });
  test("invalid tab prefix warns", () => {
    const { cfg, warnings } = resolveProps({ agent_rows: [[{ token: "tab_stripped", prefix: "nope" }]] }, theme);
    expect(cfg.agent_rows[0][0]).toEqual({ token: "tab_stripped" });
    expect(warnings.length).toBe(1);
  });
  test("format on wrong token warns", () => {
    const { warnings } = resolveProps({ space_rows: [[{ token: "name", format: "{}" }]] }, theme);
    expect(warnings.length).toBe(1);
  });
  test("unknown tokens skipped with a warning, custom $ tokens kept", () => {
    const { cfg, warnings } = resolveProps({ space_rows: [["name", "bogus", "$task"]] }, theme);
    expect(cfg.space_rows[0].map((t) => t.token)).toEqual(["name", "$task"]);
    expect(warnings.length).toBe(1);
  });
  test("agent-only token not valid in space rows", () => {
    const { cfg } = resolveProps({ space_rows: [["tab", "name"]] }, theme);
    expect(cfg.space_rows[0].map((t) => t.token)).toEqual(["name"]);
  });
  test("bad values fall back with warnings", () => {
    const { cfg, warnings } = resolveProps({ row_gap: -1, agent_children: "nope", compact_tree: "y",
      highlight_from: "x", token_link_click: "shift+bogus", colors: { index: "red" }, space_rows: 7 }, theme);
    expect(cfg.row_gap).toBe(0);
    expect(cfg.agent_children).toBe("expanded");
    expect(cfg.compact_tree).toBe(true);
    expect(cfg.highlight_from).toBe("row");
    expect(cfg.token_link_click).toBe("click");
    expect(cfg.colors.index).toBe("#0000ff");
    expect(cfg.space_rows).toEqual(resolveProps({}, theme).cfg.space_rows);
    expect(warnings.length).toBe(7);
  });
  test("modifier combos and group_gap", () => {
    expect(resolveProps({ glyph_font: " Menlo " }, theme).cfg.glyph_font).toBe("Menlo");
    expect(resolveProps({ glyph_font: 3 }, theme).cfg.glyph_font).toBe("JetBrainsMono Nerd Font");
    const { cfg, warnings } = resolveProps({ token_link_click: "Ctrl+Alt", group_gap: 2 }, theme);
    expect(cfg.token_link_click).toBe("ctrl+alt");
    expect(cfg.group_gap).toBe(2);
    expect(warnings).toEqual([]);
  });
  test("non-object raw", () => {
    expect(resolveProps(null, theme).warnings).toEqual([]);
  });
});

describe("text_sizes", () => {
  test("defaults, overrides and rejects", () => {
    expect(resolveProps({}, theme).cfg.text_sizes).toEqual(TEXT_SIZES);
    const { cfg, warnings } = resolveProps({ text_sizes: { space: 16, worktree: "big", agent: 99, nope: 12 } }, theme);
    expect(cfg.text_sizes.space).toBe(16);
    expect(cfg.text_sizes.worktree).toBe(TEXT_SIZES.worktree);
    expect(cfg.text_sizes.agent).toBe(TEXT_SIZES.agent);
    expect(warnings.filter((w) => w.startsWith("text_sizes.")).length).toBe(3);
  });
});

describe("fork_glyph", () => {
  test("default, custom, empty turns it off, non-string falls back", () => {
    expect(resolveProps({}, theme).cfg.fork_glyph).toBe("\u{F402}");
    expect(resolveProps({ fork_glyph: " Y " }, theme).cfg.fork_glyph).toBe("Y");
    expect(resolveProps({ fork_glyph: "" }, theme).cfg.fork_glyph).toBe("");
    expect(resolveProps({ fork_glyph: 3 }, theme).cfg.fork_glyph).toBe("\u{F402}");
  });
});
