import { describe as group, expect, test } from "bun:test";
import { runningAgent, resumeLine, shq } from "../restart.js";

group("runningAgent", () => {
  const rec = (agent, fgArgv, fgPid = 2) => ({ pid: 1, session: { agent, id: "s1" }, foreground: { argv: fgArgv, pid: fgPid } });
  test("claude or codex in front of its shell", () => {
    expect(runningAgent(rec("claude", ["claude", "--continue"]))).toBe("claude");
    expect(runningAgent(rec("codex", ["/opt/bin/codex"]))).toBe("codex");
  });
  test("a wrapper counts when the app shows the agent's program", () => {
    expect(runningAgent(rec("claude", ["cswap", "run"]), "claude")).toBe("claude");
    expect(runningAgent(rec("claude", ["cswap", "run"]))).toBeNull();
  });
  test("not when the shell is in front, or another program runs where the chat was", () => {
    expect(runningAgent(rec("claude", ["/bin/zsh"], 1))).toBeNull();
    expect(runningAgent(rec("claude", ["/Users/x/.local/bin/agent"]), "agent")).toBeNull();
    expect(runningAgent(rec("claude", ["kv"]), "kv")).toBeNull();
  });
  test("not without a Claude or Codex session", () => {
    expect(runningAgent({ pid: 1, foreground: { argv: ["claude"], pid: 2 } })).toBeNull();
    expect(runningAgent(rec("pi", ["pi"]))).toBeNull();
  });
});

group("resumeLine", () => {
  test("claude on the default account: no CLAUDE_CONFIG_DIR", () => {
    expect(resumeLine("claude", { id: "abc", folder: "/h/dot files", transcript: "/h/.claude/projects/-h-dot-files/abc.jsonl", home: "/h" }))
      .toBe("cd -- '/h/dot files' && claude --resume abc");
  });
  test("claude on another account passes its config dir", () => {
    expect(resumeLine("claude", { id: "abc", folder: "/h/d", transcript: "/h/.claude-work/projects/-h-d/abc.jsonl", home: "/h" }))
      .toBe("cd -- /h/d && CLAUDE_CONFIG_DIR=/h/.claude-work claude --resume abc");
  });
  test("codex, with and without its own CODEX_HOME", () => {
    expect(resumeLine("codex", { id: "019a", folder: "/h/d", home: "/h" })).toBe("cd -- /h/d && codex resume 019a");
    expect(resumeLine("codex", { id: "019a", codexHome: "/h/.codex", home: "/h" })).toBe("codex resume 019a");
    expect(resumeLine("codex", { id: "019a", codexHome: "/h/.codex-2", home: "/h" })).toBe("CODEX_HOME=/h/.codex-2 codex resume 019a");
  });
  test("quotes what the shell would split", () => {
    expect(shq("it's")).toBe(`'it'\\''s'`);
  });
});
