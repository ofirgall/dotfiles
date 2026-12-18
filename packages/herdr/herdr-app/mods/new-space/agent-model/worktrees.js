// The checkouts of a repo (`git worktree list --porcelain`) and the space that shows one. Pure:
// callers run git (on the right machine) and hand the output in.

/** @typedef {{ path: string, branch: string | null, main: boolean, locked: boolean }} Worktree */
/** @typedef {{ id?: string }} Tab */
/** @typedef {{ machine?: string | null, tabs?: Tab[], folder?: string | null, [key: string]: any }} SpaceLike */
/** @typedef {{ tab?: string, cwd?: string | null, [key: string]: any }} PaneLike */

/** git's arguments for every checkout of the repo whose folder git runs in. */
export const worktreeListArgs = () => ["worktree", "list", "--porcelain"];

/** git's arguments for each local branch's last commit time. */
export const lastCommitArgs = () => ["for-each-ref", "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads"];

/**
 * The checkouts, in git's order (the main checkout first): `branch` is null for a detached head,
 * `locked` for a `git worktree lock`. Bare and prunable entries are left out. Unreadable text: [].
 * @param {string} stdout
 * @returns {Worktree[]}
 */
export function parseWorktrees(stdout) {
  const out = [];
  for (const block of String(stdout ?? "").split(/\n\n+/)) {
    const lines = block.split("\n").map((l) => l.replace(/\r$/, ""));
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || lines.some((l) => l === "bare" || l.startsWith("prunable"))) continue;
    const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
    out.push({ path, branch, main: out.length === 0, locked: lines.some((l) => l === "locked" || l.startsWith("locked ")) });
  }
  return out;
}

/** `lastCommitArgs()` output as branch → unix seconds (0 when unreadable). @param {string} stdout @returns {Map<string, number>} */
export function parseLastCommit(stdout) {
  const out = new Map();
  for (const line of String(stdout ?? "").split("\n")) {
    const [branch, at] = line.split("\t");
    if (branch) out.set(branch, Number(at) || 0);
  }
  return out;
}

/** The checkouts with `at` (the branch's last commit, 0 when none), the main one first, then the most
 *  recently committed. @param {string} listOut @param {string} commitOut */
export function checkouts(listOut, commitOut) {
  const when = parseLastCommit(commitOut);
  return parseWorktrees(listOut)
    .map((w) => ({ ...w, at: w.branch ? (when.get(w.branch) ?? 0) : 0 }))
    .sort((a, b) => Number(b.main) - Number(a.main) || b.at - a.at);
}

/** Where a space is now: its first terminal's live folder, else where it was made.
 *  @param {SpaceLike | null | undefined} space @param {PaneLike[]} panes @returns {string | null} */
export function place(space, panes) {
  if (!space) return null;
  const tabs = new Set((space.tabs ?? []).map((c) => c.id));
  return (panes ?? []).find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder || null;
}

/**
 * The space showing a checkout: the one on machine `on` (null: this computer) whose place is in it,
 * the deepest checkout winning. `checkouts`: [{ path }] of the same repo.
 * @template {SpaceLike} S
 * @param {string} path @param {{ path: string }[]} checkouts @param {string | null | undefined} on
 * @param {S[]} spaces @param {PaneLike[]} panes @returns {S | null}
 */
export function spaceOf(path, checkouts, on, spaces, panes) {
  const inside = (/** @type {string} */ p, /** @type {string} */ dir) => p === dir || p.startsWith(dir + "/");
  return (spaces ?? []).find((s) => {
    if ((s.machine ?? null) !== (on ?? null)) return false;
    const at = place(s, panes)?.replace(/\\/g, "/");
    if (!at || !inside(at, path)) return false;
    return !checkouts.some((c) => c.path !== path && c.path.length > path.length && inside(at, c.path));
  }) ?? null;
}

/**
 * A worktree folder by its path alone, for folders that no longer exist (so git cannot say):
 *  - `<p>/.ez/<repo>/<name>[/...]` → repo `<p>/<repo>`, worktree `<p>/.ez/<repo>/<name>` (ez's layout);
 *  - `<repo>/.claude/worktrees/<name>[/...]` → repo `<repo>`, worktree `<repo>/.claude/worktrees/<name>`.
 * `name` is the worktree's folder name, normally its branch. null for any other folder.
 * @param {string | null | undefined} folder
 * @returns {{ repo: string, name: string, root: string, layout: "ez" | "claude" } | null}
 */
export function goneWorktree(folder) {
  const f = String(folder ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const ez = /^(.*)\/\.ez\/([^/]+)\/([^/]+)(?:\/.*)?$/.exec(f);
  if (ez) return { repo: `${ez[1]}/${ez[2]}`, name: ez[3], root: `${ez[1]}/.ez/${ez[2]}/${ez[3]}`, layout: "ez" };
  const cl = /^(.+)\/\.claude\/worktrees\/([^/]+)(?:\/.*)?$/.exec(f);
  if (cl) return { repo: cl[1], name: cl[2], root: `${cl[1]}/.claude/worktrees/${cl[2]}`, layout: "claude" };
  return null;
}

/** A repo common dir or main checkout as the repo's folder: `<r>/.git` and a bare `<p>/.bare` stand for `<r>` / `<p>`. */
const normaliseRepo = (p) => String(p ?? "").replace(/\/+$/, "").replace(/\/\.(?:git|bare)$/, "");
const baseName = (p) => (String(p).split("/").filter(Boolean).pop() ?? "").replace(/\.git$/, "");

/**
 * The repo a folder belongs to, for the automatic groups. `repoOf(folder)` (git: the common dir of a
 * folder that exists) decides when it answers; otherwise, for folders git cannot answer for, the path
 * rule: `<p>/.ez/<repo>/<branch>` is `<p>/<repo>`, `<repo>/.claude/worktrees/<x>` is `<repo>`, and any
 * other folder is its own repo (a folder that is not in a git repo is its own group). No folder: "".
 * @param {string | null | undefined} folder
 * @param {((folder: string) => string | null | undefined) | undefined} [repoOf]
 * @returns {{ key: string, name: string }}
 */
export function repoGroup(folder, repoOf) {
  const f = String(folder ?? "").replace(/\/+$/, "");
  if (!f) return { key: "", name: "No folder" };
  let common = null;
  try { common = repoOf ? repoOf(f) : null; } catch { common = null; }
  const key = common ? normaliseRepo(common) : goneWorktree(f)?.repo ?? f;
  return { key, name: baseName(key) || key };
}
