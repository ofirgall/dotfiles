import { describe as group, expect, test } from "bun:test";
import { spaceFor, sessionFolder, projectName, parseProcEnv, inheritedEnv, sessionId, configDir, accountEnv, forkArgv, resumeArgv, runningTerminal, forkName, parseRequest, parseCommand, parseModes } from "../model.js";

const HOME = "/Users/me";
const DEF = `${HOME}/.claude/projects/-repo/aaaa.jsonl`;
const SWAP = `${HOME}/.claude-swap-backup/sessions/2-me/projects/-repo/bbbb.jsonl`;
const CHILD = "53be3b3e-5d73-47e8-be55-a239ca42d90f";

group("transcript paths", () => {
  test("session id and config dir", () => {
    expect(sessionId(DEF)).toBe("aaaa");
    expect(configDir(SWAP)).toBe(`${HOME}/.claude-swap-backup/sessions/2-me`);
    expect(sessionId(null)).toBeNull();
    expect(configDir("/tmp/x.jsonl")).toBeNull();
  });

  test("the default account unsets CLAUDE_CONFIG_DIR, another sets it", () => {
    expect(accountEnv(DEF, HOME)).toEqual(["-u", "CLAUDE_CONFIG_DIR"]);
    expect(accountEnv(SWAP, HOME)).toEqual([`CLAUDE_CONFIG_DIR=${HOME}/.claude-swap-backup/sessions/2-me`]);
  });
});

group("forkArgv", () => {
  test("a bare session forks under its account with the lineage env and the message last", () => {
    const a = forkArgv(SWAP, { child: CHILD, message: "try X", modes: new Map([["bbbb", "bare"]]), home: HOME });
    expect(a).toEqual([
      "env", `CLAUDE_CONFIG_DIR=${HOME}/.claude-swap-backup/sessions/2-me`,
      "HERDR_FORKED_FROM=bbbb", `HERDR_FORKED_FROM_TRANSCRIPT=${SWAP}`, `HERDR_FORK_SESSION=${CHILD}`,
      "claude", "--resume", "bbbb", "--fork-session", "--session-id", CHILD, "try X",
    ]);
  });

  test("a sidekick session (the default) forks under kv --ai, env around it, message left to be typed", () => {
    const a = forkArgv(DEF, { child: CHILD, message: "try X", home: HOME });
    expect(a.slice(0, 3)).toEqual(["env", "-u", "CLAUDE_CONFIG_DIR"]);
    expect(a.slice(a.indexOf("kv"), a.indexOf("kv") + 4)).toEqual(["kv", "--ai", "--", "claude"]);
    expect(a).not.toContain("try X");
    expect(a.at(-1)).toBe(CHILD);
  });

  test("nothing to fork without a transcript or child id", () => {
    expect(forkArgv(null, { child: CHILD })).toBeNull();
    expect(forkArgv(DEF, {})).toBeNull();
  });
});

test("resumeArgv resumes the way it ran, no fork flags", () => {
  expect(resumeArgv(DEF, { modes: new Map([["aaaa", "bare"]]), home: HOME })).toEqual(["env", "-u", "CLAUDE_CONFIG_DIR", "claude", "--resume", "aaaa"]);
  expect(resumeArgv(SWAP, { home: HOME })).toEqual(["env", `CLAUDE_CONFIG_DIR=${HOME}/.claude-swap-backup/sessions/2-me`, "kv", "--ai", "--", "claude", "--resume", "bbbb"]);
});

test("runningTerminal finds the session by its transcript label", () => {
  const ts = [{ address: "t1", labels: {} }, { address: "t2", labels: { "claude.transcript": SWAP } }];
  expect(runningTerminal("bbbb", ts)).toBe("t2");
  expect(runningTerminal("zzzz", ts)).toBeNull();
});

test("forkName", () => {
  expect(forkName("auth")).toBe("auth ⑂");
  expect(forkName("3")).toBe("⑂ fork");
  expect(forkName(null)).toBe("⑂ fork");
});

test("parseRequest keeps a message, a uuid session and an absolute transcript only", () => {
  expect(parseRequest(JSON.stringify({ message: "do X", session: CHILD.toUpperCase(), transcript: SWAP }))).toEqual({ message: "do X", session: CHILD, transcript: SWAP });
  expect(parseRequest(JSON.stringify({ message: " ", session: "../x", transcript: "rel.jsonl" }))).toEqual({ message: null, session: null, transcript: null });
  expect(parseRequest("nope")).toBeNull();
});

test("parseCommand", () => {
  expect(parseCommand("tab")).toEqual({ verb: "tab", terminal: null });
  expect(parseCommand("split:t3")).toEqual({ verb: "split", terminal: "t3" });
  expect(parseCommand(`open:${DEF}`)).toEqual({ verb: "open", transcript: DEF });
  expect(parseCommand("open")).toBeNull();
  expect(parseCommand("nope")).toBeNull();
});

test("parseModes", () => {
  expect(parseModes("a\tsidekick\nb\tbare\n\n")).toEqual(new Map([["a", "sidekick"], ["b", "bare"]]));
});

group("the parent's environment", () => {
  const argv = ["/Users/me/.local/bin/claude", "--model", "opus"];
  const ps = "/Users/me/.local/bin/claude --model opus AWS_PROFILE=dev FZF_DEFAULT_OPTS=--height 40% --color=fg:1 HC_TERMINAL_ID=t1 NVIM=/tmp/n.sock CLAUDE_CONFIG_DIR=/x PWD=/repo GOPATH=/go _=/usr/bin/env\n";

  test("macOS ps output: the command stripped, values with spaces kept", () => {
    const env = parseProcEnv(ps, { argv });
    expect(env).toContainEqual(["FZF_DEFAULT_OPTS", "--height 40% --color=fg:1"]);
    expect(env).toContainEqual(["AWS_PROFILE", "dev"]);
    expect(env.length).toBe(8);
  });

  test("a command that doesn't match gives nothing", () => {
    expect(parseProcEnv(ps, { argv: ["nvim"] })).toEqual([]);
    expect(parseProcEnv("", { argv })).toEqual([]);
  });

  test("Linux environ lines", () => {
    expect(parseProcEnv("A=1\nB=x=y\nbad\n", { linux: true })).toEqual([["A", "1"], ["B", "x=y"]]);
  });

  test("the fork takes the parent's context, not its terminal, editor server, session or account", () => {
    expect(inheritedEnv(parseProcEnv(ps, { argv }))).toEqual(["AWS_PROFILE=dev", "FZF_DEFAULT_OPTS=--height 40% --color=fg:1", "GOPATH=/go"]);
    expect(inheritedEnv([["CLAUDE_CODE_SESSION_ID", "x"], ["HC_SCOPE", "y"], ["SIDEKICK_NVIM", "1"], ["TERM_PROGRAM", "g"], ["HERDR_FORK_SESSION", "s"]])).toEqual([]);
  });

  test("forkArgv puts the inherited variables after the account", () => {
    const a = forkArgv(DEF, { child: CHILD, home: HOME, inherit: ["AWS_PROFILE=dev"], modes: new Map([["aaaa", "bare"]]) });
    expect(a.slice(0, 5)).toEqual(["env", "-u", "CLAUDE_CONFIG_DIR", "AWS_PROFILE=dev", "HERDR_FORKED_FROM=aaaa"]);
  });
});

group("sessionFolder", () => {
  const T = `${HOME}/.claude/projects/-Users-me-dotfiles/x.jsonl`;
  test("walks up from a folder the chat cd'd into to the folder it started in", () => {
    expect(sessionFolder(T, ["/Users/me/dotfiles/packages/herdr"])).toBe("/Users/me/dotfiles");
  });
  test("tries each candidate, best first", () => {
    expect(sessionFolder(T, ["/tmp/elsewhere", "/Users/me/dotfiles"])).toBe("/Users/me/dotfiles");
  });
  test("dots and other marks encode as dashes (a .ez worktree)", () => {
    expect(projectName("/Users/me/work/.ez/atlas/a_b")).toBe("-Users-me-work--ez-atlas-a-b");
    expect(sessionFolder(`${HOME}/.claude/projects/-Users-me-work--ez-atlas/y.jsonl`, ["/Users/me/work/.ez/atlas/src"])).toBe("/Users/me/work/.ez/atlas");
  });
  test("no match: the first candidate; none: null", () => {
    expect(sessionFolder(T, ["/opt/x", "/opt/y"])).toBe("/opt/x");
    expect(sessionFolder(T, [null, "rel"])).toBeNull();
  });
});

group("spaceFor", () => {
  const spaces = [{ id: "a" }, { id: "b" }, { id: "r", machine: "box" }];
  const pane = (space, cwd) => ({ space, cwd });
  test("a space with a pane in the folder itself wins over one with a pane under it", () => {
    expect(spaceFor("/h/dotfiles", spaces, [pane("a", "/h/dotfiles/sub"), pane("b", "/h/dotfiles")], "/h")).toBe("b");
  });
  test("a pane under the folder, then a pane above it, but never home", () => {
    expect(spaceFor("/h/dotfiles", spaces, [pane("b", "/h/dotfiles/x")], "/h")).toBe("b");
    expect(spaceFor("/h/dotfiles/x", spaces, [pane("a", "/h/dotfiles")], "/h")).toBe("a");
    expect(spaceFor("/h/dotfiles", spaces, [pane("a", "/h")], "/h")).toBeNull();
  });
  test("a pane belongs to the space holding its tab", () => {
    expect(spaceFor("/h/dotfiles", [{ id: "a", tabs: [{ id: "t1" }] }, { id: "b", tabs: [{ id: "t2" }] }], [{ tab: "t2", cwd: "/h/dotfiles" }], "/h")).toBe("b");
  });
  test("remote spaces and unrelated folders don't count", () => {
    expect(spaceFor("/h/dotfiles", spaces, [pane("r", "/h/dotfiles"), pane("a", "/h/other")], "/h")).toBeNull();
    expect(spaceFor("/h/dotfiles-old", spaces, [pane("a", "/h/dotfiles")], "/h")).toBeNull();
  });
});
