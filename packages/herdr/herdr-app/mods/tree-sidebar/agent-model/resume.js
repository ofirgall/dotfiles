// How a chosen fr session opens (the logic bin/herdr-fr had): which terminal already runs it, or
// the folder and argv for a new one; and how a deleted worktree is recreated first. No imports from
// the app.

import { goneWorktree } from "./worktrees.js";
import { addArgs, sessionNewArgs } from "./ez.js";

/** Where a machine keeps its session launch modes, under its `<state>` folder. */
export const sessionsFile = (stateDir) => `${String(stateDir ?? "").replace(/\/+$/, "")}/herdr-app/claude-sessions.tsv`;

/** Session id → "sidekick" | "bare" from claude-sessions.tsv (the SessionStart hook's); first wins. */
export function parseModes(tsv) {
  const modes = new Map();
  for (const line of String(tsv ?? "").split("\n")) {
    const [id, mode] = line.split("\t");
    if (id && mode && !modes.has(id)) modes.set(id, mode.trim());
  }
  return modes;
}

/** The terminal running a session: its public `session.id`, else (Claude) its claude.transcript label ending in `<id>.jsonl`. Only
 *  terminals of `machine` count (absent: this computer's, the ones with no `machine`). */
/** @param {string} id @param {any[]} [terminals] @param {{ machine?: string | null }} [opts] */
export function runningTerminal(id, terminals, { machine = null } = {}) {
  for (const t of terminals ?? []) {
    if ((t?.machine || null) !== (machine || null)) continue;
    if (t?.session?.id === id) return t.address;
    const transcript = t?.labels?.["claude.transcript"];
    if (transcript && transcript.split("/").pop() === `${id}.jsonl`) return t.address;
  }
  return null;
}

const trim = (p) => (typeof p === "string" && p.length > 1 ? p.replace(/\/+$/, "") : p);

/**
 * The open space a session resumes into: the first of `spaces` ({ id, folder, machine? }) on the
 * session's machine whose folder is the session's directory. null for none.
 * @param {string | null | undefined} directory
 * @param {{ id: string, folder?: string | null, machine?: string | null }[]} spaces
 * @param {string | null} [machine]
 */
export function spaceFor(directory, spaces, machine = null) {
  const dir = trim(directory);
  if (!dir) return null;
  for (const s of spaces ?? []) {
    if ((s?.machine || null) === (machine || null) && s.folder && trim(s.folder) === dir) return s.id;
  }
  return null;
}

/**
 * What Enter does with a session:
 *  - { focus: terminal } when a terminal already runs it;
 *  - else { folder, argv } for space.new, in the session's folder ($HOME when gone), launched
 *    the way it ran. fr's Claude commands are `claude …`, `env -u CLAUDE_CONFIG_DIR claude …`
 *    (the default store while the env points at a cswap profile) and `cswap run <account> -- …`,
 *    all ending in `--resume <id>`. One that ran as a KoalaVim sidekick (or wasn't recorded,
 *    as almost every Claude session here runs in kv) reopens under `kv --ai --`, kv as its
 *    parent; one recorded "bare" keeps fr's command. Other agents keep fr's command.
 * With `spaces` (the open spaces: { id, folder, machine? }) a launch plan also says where it opens:
 * `space` is the open space on that machine whose folder is the session's folder (the caller
 * runs `tab.new` in it), or null (it runs `space.new`). Without `spaces` there is no `space` key.
 * A folder that is gone never matches (it opens in home: see `worktreePlan` to recreate it).
 * @param {any} session
 * @param {{ terminals?: any[], modes?: Map<string, string>, folderExists?: (dir: string) => boolean, home?: string, machine?: string | null, spaces?: { id: string, folder?: string | null, machine?: string | null }[] }} [opts]
 */
export function plan(session, { terminals = [], modes = new Map(), folderExists = () => true, home = "", machine = null, spaces } = {}) {
  const cmd = session?.resume_command ?? [];
  if (!cmd.length) return null;
  const live = session.id ? runningTerminal(session.id, terminals, { machine }) : null;
  if (live) return { focus: live };
  const here = !!session.directory && folderExists(session.directory);
  const folder = here ? session.directory : home;
  const placed = (p) => (spaces ? { ...p, space: here ? spaceFor(session.directory, spaces, machine) : null } : p);
  const id = cmd[cmd.length - 1];
  const claude = cmd[cmd.length - 2] === "--resume" &&
    (cmd[0] === "claude" || cmd[0] === "cswap" || (cmd[0] === "env" && cmd[3] === "claude"));
  if (!claude) return placed({ folder, argv: cmd });
  const terminal = runningTerminal(id, terminals, { machine });
  if (terminal) return { focus: terminal };
  if ((modes.get(id) ?? "sidekick") !== "sidekick") return placed({ folder, argv: cmd });
  let argv;
  if (cmd[0] === "cswap") argv = ["kv", "--ai", "--", "cswap", cmd[2], ...cmd.slice(cmd.indexOf("--") + 1)];
  else if (cmd[0] === "env") argv = ["kv", "--ai", "--", "claude", ...cmd.slice(4)];
  else argv = ["kv", "--ai", "--", "claude", ...cmd.slice(1)];
  return placed({ folder, argv });
}

// Recreating a deleted worktree. The caller runs `git` (or `ez`) on the session's machine, in
// the repo, with the arguments built here; nothing here touches the world.

/** git's arguments to list every local and remote branch of the repo git runs in (`parseRefs` reads it). */
export const branchRefsArgs = () => ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"];

/**
 * `branchRefsArgs()` output as { local: Set<branch>, remote: Map<branch, remotes[]> } (remotes
 * sorted, `origin` first; `<remote>/HEAD` left out). Unreadable text: empty.
 * @param {string} stdout
 * @returns {{ local: Set<string>, remote: Map<string, string[]> }}
 */
export function parseRefs(stdout) {
  const local = new Set();
  const remote = new Map();
  for (const line of String(stdout ?? "").split("\n")) {
    const ref = line.trim();
    if (ref.startsWith("refs/heads/")) local.add(ref.slice(11));
    else if (ref.startsWith("refs/remotes/")) {
      const rest = ref.slice(13);
      const at = rest.indexOf("/");
      if (at < 1) continue;
      const name = rest.slice(at + 1);
      if (name === "HEAD") continue;
      remote.set(name, [...(remote.get(name) ?? []), rest.slice(0, at)]);
    }
  }
  for (const [k, v] of remote) remote.set(k, [...new Set(v)].sort((a, b) => (a === "origin" ? -1 : b === "origin" ? 1 : a < b ? -1 : 1)));
  return { local, remote };
}

/**
 * What to ask when resuming a conversation whose folder is gone and was a worktree of a repo.
 * `folder`: the gone folder; it must have ez's or Claude's worktree layout (see `goneWorktree`),
 * else null: it was no known worktree, so resume in the home folder and say the folder is gone.
 * `refs`: the output of `branchRefsArgs()` run in the repo (`worktrees.goneWorktree(folder).repo`,
 * or `repo` here when the caller knows the main checkout better). `defaultBranch`: the repo's
 * default (ez's `default_branch`), else `main` or `master` when present.
 *
 * Returns { root (the folder to create), repo (where git runs: nest the new space under the
 * space of this folder), name (the worktree's name, its likely branch), layout, choices } with
 * the choices that exist, in order (each { id, label, ref?, branch?, needsRef? }):
 *   local   "Local branch <name>"       when the branch exists
 *   remote  "<remote>/<name>"           when pushed
 *   new     "New branch from <default>" a fresh branch (<name>, else <name>-2, ...) off the default branch
 *   ref     "Another ref…"              always: the person types a branch, tag or commit (`needsRef`)
 * Build the command for the chosen one with `worktreeArgs`.
 * @param {{ folder: string, refs?: string, defaultBranch?: string | null, repo?: string | null, ez?: boolean, registered?: boolean }} input
 */
export function worktreePlan({ folder, refs = "", defaultBranch = null, repo = null, ez = false, registered = true }) {
  const gone = goneWorktree(folder);
  if (!gone) return null;
  const { local, remote } = parseRefs(refs);
  const name = gone.name;
  const choices = [];
  if (local.has(name)) choices.push({ id: "local", label: `Local branch ${name}`, ref: name, branch: name });
  const remotes = remote.get(name);
  if (remotes?.length) choices.push({ id: "remote", label: `${remotes[0]}/${name}`, ref: `${remotes[0]}/${name}`, branch: name });
  const def = defaultBranch || ["main", "master"].find((b) => local.has(b) || remote.has(b)) || null;
  if (def && (local.has(def) || remote.has(def))) {
    let branch = name;
    for (let i = 2; local.has(branch) || remote.has(branch); i++) branch = `${name}-${i}`;
    const base = local.has(def) ? def : `${remote.get(def)?.[0]}/${def}`;
    choices.push({ id: "new", label: `New branch from ${def}`, ref: base, branch });
  }
  choices.push({ id: "ref", label: "Another ref…", needsRef: true });
  return { root: gone.root, repo: repo || gone.repo, name, layout: gone.layout, ez: !!ez && gone.layout === "ez", registered: !!registered, choices };
}

/**
 * The command that recreates the worktree for a chosen `worktreePlan` choice (its `id`; `ref` is
 * the typed ref of "ref"): { cmd, args, cwd, before? } to run on the session's machine, `before`
 * (`ez add`, when ez will make the worktree and does not know the repo yet) first. { error } for
 * an unknown choice or an unusable ref (empty, starting with "-", or with a space).
 *  - local:  `git worktree add <root> <branch>`
 *  - remote: `git worktree add --track -b <branch> <root> <remote>/<branch>` (detached when the local branch exists)
 *  - new:    `git worktree add -b <new> <root> <default>`; for ez's own layout, ez makes it:
 *            `ez session new <name> -r <repo> --on-create none --json`
 *  - ref:    `git worktree add <root> <ref>`
 * @param {NonNullable<ReturnType<typeof worktreePlan>>} plan
 * @param {string} id @param {string} [typed]
 * @returns {{ cmd: string, args: string[], cwd: string, before?: { cmd: string, args: string[], cwd: string } } | { error: string }}
 */
export function worktreeArgs(plan, id, typed = "") {
  const choice = plan.choices.find((c) => c.id === id);
  if (!choice) return { error: "That choice is not available." };
  const git = (/** @type {string[]} */ args) => ({ cmd: "git", args: ["worktree", "add", ...args], cwd: plan.repo });
  if (id === "local") return git([plan.root, /** @type {string} */ (choice.ref)]);
  if (id === "remote") {
    const hasLocal = plan.choices.some((c) => c.id === "local");
    return hasLocal ? git(["--detach", plan.root, /** @type {string} */ (choice.ref)]) : git(["--track", "-b", /** @type {string} */ (choice.branch), plan.root, /** @type {string} */ (choice.ref)]);
  }
  if (id === "new") {
    if (plan.ez && choice.branch === plan.name) {
      const make = { cmd: "ez", args: sessionNewArgs(plan.name, plan.repo, { onCreate: "none" }), cwd: plan.repo };
      return plan.registered ? make : { ...make, before: { cmd: "ez", args: addArgs(plan.repo), cwd: plan.repo } };
    }
    return git(["-b", /** @type {string} */ (choice.branch), plan.root, /** @type {string} */ (choice.ref)]);
  }
  const ref = String(typed ?? "").trim();
  if (!ref || ref.startsWith("-") || /\s/.test(ref)) return { error: "Type a branch, tag or commit." };
  return git([plan.root, ref]);
}
