// ez (repos, workspaces, worktree sessions, background jobs): its arguments and its JSON, read
// defensively. Pure: callers run `ez` (with `--no-color`) and hand the output in.
//
// Parsers never throw. Output that can't be read gives an empty result that carries the reason
// (`parseError(result)`); unknown fields and lines that are not JSON are ignored.

/** @typedef {{ id: string, name: string, path: string, is_git: boolean, default_branch: string | null, branch: string | null, last_accessed: string | null, sessions: number | null }} Repo */
/** @typedef {{ path: string, name: string, is_git: boolean, repo_id: string | null }} WorkspaceProject */
/** @typedef {{ name: string, committed_at: string | null, is_default: boolean, current: boolean, remote_only: boolean, checkout: string | null, session: string | null }} Branch */
/** @typedef {{ id?: string, kind?: string, status?: string, session_name?: string, error?: string | null, log?: string | null, repo_path?: string | null, path?: string | null, stage?: string | null, [key: string]: any }} Job */

export const trimSlash = (/** @type {string} */ p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
export const basename = (/** @type {any} */ p) => trimSlash(String(p ?? "")).split("/").pop() || "/";
const str = (/** @type {any} */ v) => (typeof v === "string" && v ? v : null);

/** ez's own arguments (callers add `--no-color` and find the binary). */
export const repoArgs = (lru = true) => ["repo", "list", "--json", ...(lru ? ["--sort", "lru"] : [])];
export const workspaceArgs = () => ["workspace", "list", "--json"];
export const branchArgs = (/** @type {string} */ repo) => ["repo", "branches", "-r", repo, "--json"];
export const addArgs = (/** @type {string} */ path) => ["add", path, "--json"];
export const touchArgs = (/** @type {string} */ repo) => ["repo", "touch", repo];
export const jobListArgs = () => ["job", "list", "--json"];

/**
 * `ez session new` arguments. `onCreate`: which on-create plugin ez runs; `"herdr"` (the default
 * when `background`) opens the space in the app when the worktree is ready, `"none"` writes
 * `--on-create none` (also overriding an `on_create` in ez's config) for callers that place the
 * space themselves. Without `background` and `onCreate`, no flag is written.
 * @param {string} branch @param {string} repo
 * @param {{ background?: boolean, onCreate?: string | null }} [opts]
 */
export function sessionNewArgs(branch, repo, { background = false, onCreate } = {}) {
  const on = onCreate ?? (background ? "herdr" : null);
  return [...(on ? ["--on-create", on] : []), "session", "new", branch, "-r", repo, "--json", ...(background ? ["--background"] : [])];
}

/** The reason a parser's result is empty, or null when the output was read. */
export const parseError = (/** @type {any} */ result) => (result && typeof result.error === "string" ? result.error : null);

const failed = (/** @type {any} */ empty, /** @type {string} */ error) => {
  if (Array.isArray(empty)) return Object.defineProperty(empty, "error", { value: error, enumerable: false });
  return { ...empty, error };
};

const snippet = (/** @type {any} */ stdout) => String(stdout ?? "").trim().split("\n").find((l) => l.trim())?.trim().slice(0, 200) || "no output";

/** The JSON value of ez's output: the whole text, else the first line that is JSON (plugin chatter
 *  and warnings may come before it). `undefined` when there is none. */
function json(/** @type {any} */ stdout) {
  const text = String(stdout ?? "").trim();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    for (const line of text.split("\n")) {
      const t = line.trim();
      if (t[0] !== "[" && t[0] !== "{") continue;
      try {
        return JSON.parse(t);
      } catch {}
    }
    return undefined;
  }
}

const array = (/** @type {any} */ stdout, /** @type {string} */ what) => {
  const out = json(stdout);
  if (Array.isArray(out)) return { list: out };
  return { error: out === undefined ? `${what}: not JSON (${snippet(stdout)})` : `${what}: expected a list` };
};

/** `ez repo list --json`: [{ id, name, path, is_git, default_branch, branch, last_accessed, sessions }].
 *  Fields a newer ez adds are ignored, ones an older ez lacks are null. Unreadable output: `[]`
 *  with `parseError(result)` set.
 *  @returns {Repo[]} */
export function parseRepos(/** @type {any} */ stdout) {
  const r = array(stdout, "ez repo list");
  if (!r.list) return failed([], r.error);
  return r.list.filter((/** @type {any} */ x) => str(x?.path)).map((/** @type {any} */ x) => ({
    id: str(x.id) ?? x.path,
    name: str(x.name) ?? basename(x.path),
    path: trimSlash(x.path),
    is_git: x.is_git !== false,
    default_branch: str(x.default_branch),
    branch: str(x.branch),
    last_accessed: str(x.last_accessed),
    sessions: Number.isInteger(x.sessions) ? x.sessions : null,
  }));
}

/** `ez workspace list --json`: [{ path, name, is_git, repo_id }]. Unreadable: `[]` plus error.
 *  @returns {WorkspaceProject[]} */
export function parseWorkspace(/** @type {any} */ stdout) {
  const r = array(stdout, "ez workspace list");
  if (!r.list) return failed([], r.error);
  return r.list.filter((/** @type {any} */ p) => str(p?.path)).map((/** @type {any} */ p) => ({
    path: trimSlash(p.path), name: str(p.name) ?? basename(p.path), is_git: p.is_git !== false, repo_id: str(p.repo_id),
  }));
}

/** `ez repo branches --json`: [{ name, committed_at, is_default, current, remote_only, checkout, session }].
 *  Unreadable: `[]` plus error.
 *  @returns {Branch[]} */
export function parseBranches(/** @type {any} */ stdout) {
  const r = array(stdout, "ez repo branches");
  if (!r.list) return failed([], r.error);
  return r.list.filter((/** @type {any} */ b) => str(b?.name)).map((/** @type {any} */ b) => ({
    name: b.name, committed_at: str(b.committed_at), is_default: !!b.is_default, current: !!b.current,
    remote_only: !!b.remote_only, checkout: str(b.checkout) ? trimSlash(b.checkout) : null, session: str(b.session),
  }));
}

/** `ez job list --json`: { dir, jobs }. Unreadable (or an ez without `job list`): `{ dir: null,
 *  jobs: [] }` plus error. Jobs keep their unknown fields; entries that are not objects are dropped.
 *  @returns {{ dir: string | null, jobs: Job[], error?: string }} */
export function parseJobs(/** @type {any} */ stdout) {
  const out = json(stdout);
  if (out === undefined) return failed({ dir: null, jobs: [] }, `ez job list: not JSON (${snippet(stdout)})`);
  if (!out || typeof out !== "object" || Array.isArray(out)) return failed({ dir: null, jobs: [] }, "ez job list: expected { dir, jobs }");
  return { dir: str(out.dir), jobs: Array.isArray(out.jobs) ? out.jobs.filter((/** @type {any} */ j) => j && typeof j === "object") : [] };
}

/** ez's last error line, without its "ez: " prefix and plugin chatter. */
export const ezError = (/** @type {any} */ text, /** @type {string} */ what) =>
  String(text ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("[plugin:")).at(-1)?.replace(/^ez: /, "") || `${what} failed.`;

/** The worktree path `ez session new --json` reports, or null. */
export function madePath(/** @type {any} */ stdout) {
  const m = json(stdout);
  return str(m?.path) ?? str(m?.worktree) ?? str(m?.repo?.path);
}

// Background jobs (`ez session new --background`): a create still running is a "creating" card, one
// that finished marks its checkout as new, one that failed is reported once.

/** Failed create jobs not reported yet. @param {Job[] | undefined} jobs @param {Set<string>} seen */
export function newFailures(jobs, seen) {
  return (jobs ?? []).filter((j) => j.kind === "create" && j.status === "failed" && !seen.has(/** @type {string} */ (j.id)));
}

/** Finished create jobs not reported yet, with the checkout they made. @param {Job[] | undefined} jobs @param {Set<string>} seen */
export function newDone(jobs, seen) {
  return (jobs ?? []).filter((j) => j.kind === "create" && j.status === "done" && j.path && !seen.has(/** @type {string} */ (j.id)));
}

/** Creates still running. @param {Job[] | undefined} jobs
 *  @returns {{ id: any, name: any, repoPath: any, stage: string | null }[]} */
export function running(jobs) {
  return (jobs ?? []).filter((j) => j.kind === "create" && j.status === "running" && j.repo_path)
    .map((j) => ({ id: j.id, name: j.session_name, repoPath: j.repo_path, stage: j.stage ?? null }));
}
