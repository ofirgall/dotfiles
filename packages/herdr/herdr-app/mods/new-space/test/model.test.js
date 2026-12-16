import { test, expect } from "bun:test";
import { readFileSync } from "fs";
import {
  repoArgs, workspaceArgs, branchArgs, addArgs, touchArgs, sessionNewArgs, parseRepos, parseWorkspace, parseBranches,
  mergeProjects, workspaceCards, rank, fuzzy, tiles, keepTile, lineName, lineAgent, branchError, validBranch, suggestBranch,
  spaceAt, plan, ezError, madePath, typedPath, tilde, moveCard,
} from "../model.js";

const today = readFileSync(new URL("./repos-1.0.json", import.meta.url), "utf8");
const H = "/Users/me";
const repos = parseRepos(JSON.stringify([
  { id: "me-dotfiles", name: "dotfiles", path: `${H}/dotfiles`, is_git: true, default_branch: "master", branch: "master", last_accessed: "2026-12-15T10:00:00Z", sessions: 2 },
  { id: "work-atlas", name: "atlas", path: `${H}/w/atlas/`, is_git: true, default_branch: "main" },
  { id: "notes", name: "notes", path: `${H}/notes`, is_git: false },
]));

test("ez arguments", () => {
  expect(repoArgs()).toEqual(["repo", "list", "--json", "--sort", "lru"]);
  expect(repoArgs(false)).toEqual(["repo", "list", "--json"]);
  expect(workspaceArgs()).toEqual(["workspace", "list", "--json"]);
  expect(branchArgs("/r")).toEqual(["repo", "branches", "-r", "/r", "--json"]);
  expect(addArgs("/r")).toEqual(["add", "/r", "--json"]);
  expect(touchArgs("me-dotfiles")).toEqual(["repo", "touch", "me-dotfiles"]);
  expect(sessionNewArgs("b", "/r")).toEqual(["session", "new", "b", "-r", "/r", "--json"]);
  expect(sessionNewArgs("b", "/r", { background: true })).toEqual(["--on-create", "herdr", "session", "new", "b", "-r", "/r", "--json", "--background"]);
});

test("today's ez repo list parses, new fields are null", () => {
  const r = parseRepos(today);
  expect(r.length).toBe(4);
  expect(r[0]).toMatchObject({ id: "ofirg-dotfiles", name: "dotfiles", is_git: true, default_branch: "master", branch: null, last_accessed: null, sessions: null });
  expect(parseRepos("error: nope")).toBeNull();
  expect(parseRepos('{"a":1}')).toBeNull();
});

test("the newer ez repo list carries branch, last_accessed and sessions; paths lose a trailing /", () => {
  expect(repos[0]).toMatchObject({ branch: "master", last_accessed: "2026-12-15T10:00:00Z", sessions: 2 });
  expect(repos[1].path).toBe(`${H}/w/atlas`);
  expect(repos[2].is_git).toBe(false);
});

test("workspace and branches parse", () => {
  const ws = parseWorkspace(JSON.stringify([{ root: `${H}/w`, path: `${H}/w/api`, name: "api", is_git: true, repo_id: "w-api" }, { root: `${H}/w`, path: `${H}/w/scratch`, name: "scratch", is_git: true, repo_id: null }]));
  expect(workspaceCards(ws)).toEqual([{ path: `${H}/w/scratch`, name: "scratch", branch: null, repo: null, is_git: true, default_branch: null, tags: ["not opened yet"] }]);
  expect(parseWorkspace("x")).toBeNull();
  const b = parseBranches(JSON.stringify([{ name: "feat-x", committed_at: "2026-12-14T10:02:11+00:00", is_default: false, current: false, remote_only: false, checkout: "/wt/feat-x", session: "feat-x" }, { name: "old", checkout: null, session: null }]));
  expect(b[0]).toEqual({ name: "feat-x", committed_at: "2026-12-14T10:02:11+00:00", is_default: false, current: false, remote_only: false, checkout: "/wt/feat-x", session: "feat-x" });
  expect(b[1].checkout).toBeNull();
  expect(parseBranches("error: unrecognized subcommand 'branches'")).toBeNull();
});

test("projects: a focused folder inside a registered repo is that repo's card, tagged here", () => {
  const cards = mergeProjects({ focusedCwd: `${H}/dotfiles/packages/x`, spaces: [`${H}/dotfiles`, `${H}/w/atlas/src`, "/tmp/t"], recent: [`${H}/old`, "/tmp/t"], repos, home: H });
  expect(cards.map((c) => c.path)).toEqual([`${H}/dotfiles`, `${H}/w/atlas`, `${H}/notes`, "/tmp/t", `${H}/old`]);
  expect(cards[0].tags).toEqual(["here", "open"]);
  expect(cards[0].repo).toBe("me-dotfiles");
  expect(cards[1].tags).toEqual(["open"]);
  expect(cards[2].tags).toEqual([]);
  expect(cards[3]).toMatchObject({ name: "t", repo: null, is_git: null, tags: ["open"] });
});

test("projects: a temp folder stays its own card; without ez, home joins", () => {
  const cards = mergeProjects({ focusedCwd: "/tmp/x", spaces: [], recent: [], repos, home: H });
  expect(cards[0]).toMatchObject({ path: "/tmp/x", name: "x", tags: ["here"] });
  const bare = mergeProjects({ focusedCwd: H, spaces: ["/a"], recent: [], repos: [], home: H });
  expect(bare.map((c) => [c.path, c.name, c.tags])).toEqual([[H, "~", ["here"]], ["/a", "a", ["open"]]]);
  expect(mergeProjects({ focusedCwd: null, repos: [], home: H }).map((c) => c.path)).toEqual([H]);
});

test("search: name before path, every word must match", () => {
  const cards = mergeProjects({ repos: [...repos, { id: "h", name: "herdr-app", path: `${H}/p/herdr-app`, is_git: true }, { id: "hz", name: "zig", path: `${H}/herdr/zig`, is_git: true }], home: H });
  expect(rank(cards, "herd").map((c) => c.name)).toEqual(["herdr-app", "zig"]);
  expect(rank([{ name: "herdr-automatic-rename", path: "/a" }, { name: "herdr", path: "/b" }], "herd").map((c) => c.name)).toEqual(["herdr", "herdr-automatic-rename"]);
  expect(rank(cards, "").length).toBe(cards.length);
  expect(rank(cards, "qqq")).toEqual([]);
  expect(rank(cards, "herd zig").map((c) => c.name)).toEqual(["zig"]);
  expect(fuzzy("dotfiles", "dtf")).not.toBeNull();
  expect(fuzzy("dotfiles", "fx")).toBeNull();
});

test("typed paths", () => {
  expect(typedPath("/tmp/scratch/", H)).toBe("/tmp/scratch");
  expect(typedPath("~/x", H)).toBe(`${H}/x`);
  expect(typedPath("~", H)).toBe(H);
  expect(typedPath("dotfiles", H)).toBeNull();
  expect(tilde(`${H}/x`, H)).toBe("~/x");
  expect(tilde(`${H}x`, H)).toBe(`${H}x`);
});

const agents = [
  { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: false, run: ["claude"], installed: true },
  { key: "codex", name: "Codex", icon: "icons/codex.svg", tint: false, run: ["codex", "--no-daemon"], installed: true },
  { key: "pi", name: "Pi", icon: "icons/pi.svg", tint: true, run: ["pi"], installed: false },
];
const ai = { key: "ai", name: "AI", icon: "ofir-icons/kv.svg", tint: true, run: ["kv", "--ai", "--prompt"], installed: true };

test("tiles: on_new_space locally is the default and sends no argv; Terminal asks for the shell", () => {
  const t = tiles("ai", agents, null, "/bin/zsh");
  expect(t.map((x) => x.key)).toEqual(["default", "terminal", "claude", "codex"]);
  expect(t[0]).toMatchObject({ name: "AI", tag: "default", argv: null, takesTask: false });
  expect(t[0].tip).toContain("`ai`");
  expect(t[1]).toMatchObject({ argv: ["/bin/zsh"], takesTask: false, tag: null });
  expect(t[2]).toMatchObject({ argv: ["claude"], takesTask: true });
});

test("tiles: programs.json's entry for the line lets the default take a first message, and is not listed twice", () => {
  const t = tiles("ai", [ai, ...agents], null, "zsh");
  expect(t.map((x) => x.key)).toEqual(["default", "terminal", "claude", "codex"]);
  expect(t[0]).toMatchObject({ argv: null, takesTask: true, taskArgv: ["kv", "--ai", "--prompt"], icon: "ofir-icons/kv.svg" });
  expect(lineAgent("kv --ai --prompt", [ai])).toBe(ai);
  expect(lineAgent("ai", [{ ...ai, installed: false }])).toBeNull();
});

test("tiles: no on_new_space, or a remote machine, makes the first installed agent the default; nothing installed: Terminal", () => {
  for (const t of [tiles("", agents), tiles("ai", agents, "devbox")]) {
    expect(t.map((x) => x.key)).toEqual(["claude", "terminal", "codex"]);
    expect(t[0]).toMatchObject({ tag: "default", argv: ["claude"] });
    expect(t[1].argv).toBeNull();
  }
  const none = tiles("", []);
  expect(none.map((x) => [x.key, x.tag, x.argv])).toEqual([["terminal", "default", null]]);
  expect(keepTile(none, "codex")).toBe("terminal");
  expect(keepTile(tiles("", agents), "codex")).toBe("codex");
  expect(lineName("claude --x")).toBe("Claude");
});

test("branch names follow git's rules", () => {
  for (const ok of ["feat-x", "ofir/fix-1", "a.b", "v1_2"]) expect(validBranch(ok)).toBe(true);
  for (const bad of ["", "my feature", "-x", "x/", "/x", "a..b", "a//b", "x.lock", ".x", "a/.b", "x.", "a~b", "a^b", "a:b", "a?b", "a*b", "a[b", "a\\b", "@", "a@{b"]) expect(validBranch(bad)).toBe(false);
  expect(branchError("my feature")).toBe("'my feature' is not a valid branch name: no spaces.");
  const d = new Date(2026, 11, 16);
  expect(suggestBranch(d)).toBe("wip-1216");
  expect(suggestBranch(d, ["wip-1216", "wip-1216-2"])).toBe("wip-1216-3");
});

test("the space at a checkout skips spaces in deeper checkouts", () => {
  const places = [{ id: "s1", path: "/r/sub/wt" }, { id: "s2", path: "/r/src" }];
  expect(spaceAt("/r", places, ["/r", "/r/sub/wt"])).toBe("s2");
  expect(spaceAt("/r/sub/wt", places)).toBe("s1");
  expect(spaceAt("/x", places)).toBeNull();
});

const term = { argv: ["/bin/zsh"], takesTask: false };
const def = { argv: null, takesTask: false };
const defTask = { argv: null, takesTask: true, taskArgv: ["kv", "--ai", "--prompt"] };
const codex = { argv: ["codex"], takesTask: true, taskArgv: ["codex"] };

test("plan: plain spaces", () => {
  expect(plan({ tile: def, folder: "/d", machine: null, repoId: "me-dotfiles" })).toEqual({ kind: "space", args: { folder: "/d", machine: "" }, touch: "me-dotfiles" });
  expect(plan({ tile: term, folder: "/d", machine: null }).args).toEqual({ folder: "/d", machine: "", argv: ["/bin/zsh"] });
  expect(plan({ tile: codex, folder: "/d", machine: "devbox", name: " n ", tab: "t", task: "fix it", background: true }).args)
    .toEqual({ folder: "/d", machine: "devbox", name: "n", tab: "t", argv: ["codex"], task: "fix it", focus: false });
  // The default with programs.json's entry: no message keeps the bare start, a message starts its run.
  expect(plan({ tile: defTask, folder: "/d" }).args).toEqual({ folder: "/d", machine: "" });
  expect(plan({ tile: defTask, folder: "/d", task: "go" }).args).toEqual({ folder: "/d", machine: "", argv: ["kv", "--ai", "--prompt"], task: "go" });
});

test("plan: refusals", () => {
  expect(plan({ tile: def, folder: "d" }).error).toMatch(/full path/);
  expect(plan({ tile: def, folder: "" }).error).toMatch(/Choose a folder/);
  expect(plan({ tile: term, folder: "/d", task: "x" }).error).toMatch(/first message/);
  expect(plan({ tile: def, folder: "/d", task: "x" }).error).toMatch(/first message/);
  expect(plan({ tile: def, folder: "/d", machine: "devbox" }, { connected: false }).error).toMatch(/devbox is not connected/);
  expect(plan({ tile: def, folder: "/d", branch: "my feature", repo: { main: "/d", registered: true } }).error).toMatch(/not a valid/);
  expect(plan({ tile: def, folder: "/d", branch: "x", repo: null }).error).toMatch(/not in a git/);
});

test("plan: branches", () => {
  const repo = { main: "/r", registered: true };
  // A branch a space shows: that space.
  expect(plan({ tile: def, folder: "/r", branch: "b", repo, existing: { checkout: "/wt/b", space: "s3" } })).toEqual({ kind: "select", id: "s3" });
  // A checkout without a space: a space there.
  expect(plan({ tile: codex, folder: "/r", branch: "b", repo, existing: { checkout: "/wt/b", space: null } })).toEqual({ kind: "space", args: { folder: "/wt/b", machine: "", argv: ["codex"] }, touch: null });
  // New, default tile: ez's background job opens it.
  expect(plan({ tile: def, folder: "/r", branch: "b", repo })).toEqual({
    kind: "ez", args: ["--on-create", "herdr", "session", "new", "b", "-r", "/r", "--json", "--background"], cwd: "/r",
    env: ["EZ_HERDR_BACKEND=app"], background: true, space: null, toast: "Creating b",
  });
  // New with an agent and a message: foreground, then space.new.
  expect(plan({ tile: codex, folder: "/r", branch: "b", repo, task: "go" })).toEqual({
    kind: "ez", args: ["session", "new", "b", "-r", "/r", "--json"], cwd: "/r", env: [], background: false,
    space: { machine: "", argv: ["codex"], task: "go" }, toast: null,
  });
  // A name or a remote machine also needs the foreground.
  expect(plan({ tile: def, folder: "/r", branch: "b", repo, name: "n" }).background).toBe(false);
  expect(plan({ tile: codex, folder: "/r", branch: "b", repo, machine: "devbox" }).space.machine).toBe("devbox");
});

test("plan: a repo ez does not know is added first, with the worktree dialog as the fallback; no ez: the worktree dialog", () => {
  const repo = { main: "/r", registered: false };
  const p = plan({ tile: codex, folder: "/r/sub", branch: "b", repo, tab: "t", task: "go" });
  expect(p.kind).toBe("add");
  expect(p.args).toEqual(["add", "/r", "--json"]);
  expect(p.next.kind).toBe("ez");
  expect(p.fallback).toEqual({ kind: "worktree", props: { folder: "/r", machine: "", branch: "b", tab: "t", argv: ["codex"], task: "go" } });
  expect(plan({ tile: def, folder: "/r", branch: "b", repo: { main: "/r", registered: true } }, { ez: false })).toEqual({ kind: "worktree", props: { folder: "/r", machine: "", branch: "b" } });
});

test("ez's output", () => {
  expect(ezError("[plugin:x] hi\nez: branch exists\n", "ez session new")).toBe("branch exists");
  expect(ezError("", "ez session new")).toBe("ez session new failed.");
  expect(madePath('{"path":"/wt/b"}')).toBe("/wt/b");
  expect(madePath('{"repo":{"path":"/r"}}')).toBe("/r");
  expect(madePath("x")).toBeNull();
  expect(moveCard(0, -1, 5)).toBe(0);
  expect(moveCard(3, 2, 5)).toBe(4);
  expect(moveCard(0, 1, 0)).toBe(0);
});
