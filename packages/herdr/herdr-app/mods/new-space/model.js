// Pure logic of the "New space" dialog: ez's arguments and JSON, the project cards, the tiles,
// branch names and the plan a Create turns into. No imports from the app (tested with bun test).

/** ez's own arguments (main.js adds `--no-color` and finds the binary). */
export const repoArgs = (lru = true) => ["repo", "list", "--json", ...(lru ? ["--sort", "lru"] : [])];
export const workspaceArgs = () => ["workspace", "list", "--json"];
export const branchArgs = (repo) => ["repo", "branches", "-r", repo, "--json"];
export const addArgs = (path) => ["add", path, "--json"];
export const touchArgs = (repo) => ["repo", "touch", repo];
export function sessionNewArgs(branch, repo, { background = false } = {}) {
  return [...(background ? ["--on-create", "herdr"] : []), "session", "new", branch, "-r", repo, "--json", ...(background ? ["--background"] : [])];
}

const parseArray = (stdout) => {
  try {
    const out = JSON.parse(stdout);
    return Array.isArray(out) ? out : null;
  } catch {
    return null;
  }
};
const str = (v) => (typeof v === "string" && v ? v : null);

/** `ez repo list --json`: [{ id, name, path, is_git, default_branch, branch, last_accessed, sessions }],
 *  null when it is not ez's JSON. Fields a newer ez adds are read when present, null otherwise. */
export function parseRepos(stdout) {
  const list = parseArray(stdout);
  if (!list) return null;
  return list.filter((r) => str(r?.path)).map((r) => ({
    id: str(r.id) ?? r.path,
    name: str(r.name) ?? basename(r.path),
    path: trimSlash(r.path),
    is_git: r.is_git !== false,
    default_branch: str(r.default_branch),
    branch: str(r.branch),
    last_accessed: str(r.last_accessed),
    sessions: Number.isInteger(r.sessions) ? r.sessions : null,
  }));
}

/** `ez workspace list --json`: [{ path, name, is_git, repo_id }], null when not ez's JSON. */
export function parseWorkspace(stdout) {
  const list = parseArray(stdout);
  if (!list) return null;
  return list.filter((p) => str(p?.path)).map((p) => ({
    path: trimSlash(p.path), name: str(p.name) ?? basename(p.path), is_git: p.is_git !== false, repo_id: str(p.repo_id),
  }));
}

/** `ez repo branches --json`: [{ name, committed_at, is_default, current, remote_only, checkout, session }]. */
export function parseBranches(stdout) {
  const list = parseArray(stdout);
  if (!list) return null;
  return list.filter((b) => str(b?.name)).map((b) => ({
    name: b.name, committed_at: str(b.committed_at), is_default: !!b.is_default, current: !!b.current,
    remote_only: !!b.remote_only, checkout: str(b.checkout) ? trimSlash(b.checkout) : null, session: str(b.session),
  }));
}

export const trimSlash = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
export const basename = (p) => trimSlash(String(p ?? "")).split("/").pop() || "/";
export const tilde = (p, home) => (home && p && (p === home || p.startsWith(home + "/")) ? `~${p.slice(home.length)}` : p || "");
export const inside = (p, dir) => !!p && !!dir && (p === dir || p.startsWith(dir === "/" ? "/" : dir + "/"));

/** A typed folder as a path: `/…` as is, `~` and `~/…` under home; null for anything else. */
export function typedPath(text, home) {
  const t = String(text ?? "").trim();
  if (t.startsWith("/")) return trimSlash(t);
  if (t === "~") return home || null;
  if (t.startsWith("~/") && home) return trimSlash(home + t.slice(1));
  return null;
}

/** A card's name: its folder's name, `~` for home. */
const cardName = (path, home) => (path === home ? "~" : basename(path));

/**
 * The project cards, de-duplicated by path (design D5):
 *  1. the focused folder, tagged "here" (its registered repo's card when it is inside one);
 *  2. ez's repos in ez's order, "open" when a space is in one;
 *  3. folders of open spaces and recent spaces ez does not know ("open" for open ones);
 *  4. home, when ez listed nothing.
 * `spaces`: the folders of this machine's open spaces; `recent`: recently closed ones.
 * Each card: { path, name, branch, repo, is_git, default_branch, tags }.
 */
export function mergeProjects({ focusedCwd = null, spaces = [], recent = [], repos = [], home = "" } = {}) {
  const out = [];
  const seen = new Map();
  const repoOf = (p) => repos.filter((r) => inside(p, r.path)).sort((a, b) => b.path.length - a.path.length)[0] ?? null;
  const add = (card) => {
    const have = seen.get(card.path);
    if (have) {
      for (const t of card.tags) if (!have.tags.includes(t)) have.tags.push(t);
      return have;
    }
    seen.set(card.path, card);
    out.push(card);
    return card;
  };
  const repoCard = (r) => ({ path: r.path, name: r.name, branch: r.branch, repo: r.id, is_git: r.is_git, default_branch: r.default_branch, tags: [] });
  const folderCard = (p) => ({ path: p, name: cardName(p, home), branch: null, repo: null, is_git: null, default_branch: null, tags: [] });
  const open = new Set(spaces.filter(Boolean).map(trimSlash));
  if (focusedCwd) {
    const f = trimSlash(focusedCwd);
    const r = repoOf(f);
    add({ ...(r ? repoCard(r) : folderCard(f)), tags: ["here"] });
  }
  for (const r of repos) {
    const card = add(repoCard(r));
    if ([...open].some((p) => inside(p, r.path)) && !card.tags.includes("open")) card.tags.push("open");
  }
  for (const p of open) if (!repoOf(p)) add({ ...folderCard(p), tags: ["open"] });
  for (const p of recent.filter(Boolean).map(trimSlash)) if (!repoOf(p)) add(folderCard(p));
  if (!repos.length && home) add(folderCard(home));
  return out;
}

/** Projects under the workspace roots that ez has not registered, as cards tagged "not opened yet". */
export function workspaceCards(projects, home = "") {
  return (projects ?? []).filter((p) => !p.repo_id).map((p) => ({
    path: p.path, name: p.name || cardName(p.path, home), branch: null, repo: null, is_git: p.is_git, default_branch: null, tags: ["not opened yet"],
  }));
}

const BOUNDARY = /[\s\-_./]/;
/** A fuzzy score of `needle` in `hay` (higher is better), or null when not every letter is there in order. */
export function fuzzy(hay, needle) {
  const h = String(hay ?? "").toLowerCase();
  const n = String(needle ?? "").toLowerCase();
  if (!n) return 0;
  let best = null;
  for (let start = h.indexOf(n[0]); start !== -1; start = h.indexOf(n[0], start + 1)) {
    let score = 0, i = start, prev = -2, ok = true;
    for (const c of n) {
      const at = h.indexOf(c, i);
      if (at === -1) { ok = false; break; }
      score += 16;
      if (at === prev + 1) score += 12;
      if (at === 0 || BOUNDARY.test(h[at - 1])) score += 10;
      if (prev >= 0) score -= Math.min(at - prev - 1, 8);
      prev = at;
      i = at + 1;
    }
    if (!ok) break;
    score -= Math.min(start, 10);
    if (best === null || score > best) best = score;
  }
  return best;
}

/** Cards matching the search text, best first: every word must match the name or the path; a
 *  name match beats a path match, then the cards' own order. No text: the cards as they are. */
export function rank(cards, text, home = "") {
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return cards;
  return cards
    .map((c, i) => {
      let s = 0;
      for (const w of words) {
        const name = fuzzy(c.name, w);
        const path = fuzzy(tilde(c.path, home), w);
        if (name === null && path === null) return null;
        s += Math.max(name === null ? -Infinity : name + 40, path ?? -Infinity);
      }
      return { c, i, s };
    })
    .filter(Boolean)
    .sort((a, b) => b.s - a.s || a.c.name.length - b.c.name.length || a.i - b.i)
    .map((x) => x.c);
}

/** A tile's label for a shell line: `ai` → "AI", `claude --x` → "Claude". */
export function lineName(line) {
  const w = String(line ?? "").trim().split(/\s+/)[0] ?? "";
  if (!w) return "Default";
  return w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1);
}

/** The installed agent programs.json declares for an `on_new_space` line: its key is the line, or
 *  its `run` joined is the line. It lets the default tile take a first message. */
export function lineAgent(line, agents) {
  const l = String(line ?? "").trim();
  if (!l) return null;
  return (agents ?? []).find((a) => a.installed && Array.isArray(a.run) && a.run.length && (a.key === l || a.run.join(" ") === l)) ?? null;
}

/**
 * What can run, in order (design D4). Each tile: { key, name, tag, argv, takesTask, taskArgv, icon, tint, tip }.
 *  - this computer with `on_new_space`: the default tile sends no argv (the app runs the line); it
 *    takes a first message when programs.json declares the line as an agent (then started as its run);
 *  - otherwise the first installed agent is the default;
 *  - Terminal: a plain shell; asked for as `[shell]` only when a bare space would run on_new_space;
 *  - every other installed agent.
 * With nothing installed and no on_new_space, Terminal is the default.
 */
export function tiles(onNewSpace, agents, machine = null, shell = "zsh") {
  const line = machine ? "" : String(onNewSpace ?? "").trim();
  const installed = (agents ?? []).filter((a) => a.installed && Array.isArray(a.run) && a.run.length);
  const out = [];
  let skip = null;
  if (line) {
    const agent = lineAgent(line, installed);
    skip = agent?.key ?? null;
    out.push({
      key: "default", name: lineName(line), tag: "default", argv: null, takesTask: !!agent, taskArgv: agent?.run ?? null,
      icon: agent?.icon ?? null, tint: agent?.tint ?? true,
      tip: `Runs \`${line}\`, your default for new spaces`,
    });
  } else if (installed.length) {
    const a = installed[0];
    skip = a.key;
    out.push({ key: a.key, name: a.name, tag: "default", argv: a.run, takesTask: true, taskArgv: a.run, icon: a.icon, tint: a.tint, tip: `Starts ${a.name} (\`${a.run.join(" ")}\`), the first agent installed${machine ? ` on ${machine}` : ""}` });
  }
  out.push({
    key: "terminal", name: "Terminal", tag: out.length ? null : "default", argv: line ? [shell] : null, takesTask: false, taskArgv: null,
    icon: "icons/shell.svg", tint: true, tip: "A plain shell, nothing else started",
  });
  for (const a of installed) {
    if (a.key === skip) continue;
    out.push({ key: a.key, name: a.name, tag: null, argv: a.run, takesTask: true, taskArgv: a.run, icon: a.icon, tint: a.tint, tip: `Starts ${a.name} (\`${a.run.join(" ")}\`)` });
  }
  return out;
}

/** The tile to keep after the tiles change: the same key when it is still there, else the first. */
export const keepTile = (list, key) => (list.some((t) => t.key === key) ? key : list[0]?.key ?? null);

/** Why a branch name is refused (git check-ref-format's rules), or null when it is fine. */
export function branchError(name) {
  const b = String(name ?? "");
  if (!b.trim()) return "Type a branch name.";
  if (/\s/.test(b)) return `'${b}' is not a valid branch name: no spaces.`;
  if (/[\x00-\x1f\x7f~^:?*[\\]/.test(b)) return `'${b}' is not a valid branch name: no ~ ^ : ? * [ or \\.`;
  if (b === "@" || b.includes("@{")) return `'${b}' is not a valid branch name.`;
  if (b.includes("..") || b.includes("//")) return `'${b}' is not a valid branch name: no '..' or '//'.`;
  if (b.startsWith("-") || b.startsWith("/") || b.endsWith("/") || b.endsWith(".")) return `'${b}' is not a valid branch name: it can't start with - or /, or end with / or '.'.`;
  if (b.split("/").some((part) => part.startsWith(".") || part.endsWith(".lock"))) return `'${b}' is not a valid branch name: no part may start with '.' or end with '.lock'.`;
  return null;
}
export const validBranch = (name) => branchError(name) === null;

/** A branch name to accept as it is: wip-<MMDD>, made unique among `taken`. */
export function suggestBranch(date = new Date(), taken = []) {
  const base = `wip-${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  const have = new Set(taken);
  if (!have.has(base)) return base;
  for (let n = 2; ; n++) if (!have.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** The space showing a folder: the space whose place (first terminal's folder) is inside it, the
 *  deepest of `others` (other checkouts) excluded. `places`: [{ id, path }] on the same machine. */
export function spaceAt(path, places, others = []) {
  return places.find((s) => inside(s.path, path) && !others.some((o) => o !== path && o.length > path.length && inside(s.path, o)))?.id ?? null;
}

/**
 * What Create does (design D6). `choice`:
 *   { tile, folder, machine, name, tab, task, background,
 *     branch: null | name, repo: { main, registered, id } | null (for a branch),
 *     existing: { checkout, space } | null (the branch's checkout and the space showing it) ,
 *     repoId: the folder's registered repo (touched after a plain space) }
 * `context`: { connected, ez (ez answered on that machine) }.
 * Returns one of
 *   { error }                                  stays open with the sentence
 *   { kind: "space", args, touch }             space.new, then `ez repo touch <touch>` unawaited
 *   { kind: "select", id }                     space.select
 *   { kind: "ez", args, cwd, env, background, space, toast }  ez session new; `space`: space.new args
 *                                              without folder, for after a foreground run
 *   { kind: "add", args, cwd, next, fallback } ez add first, then `next`, else `fallback`
 *   { kind: "worktree", props }                the ez-worktree dialog makes it
 */
export function plan(choice, { connected = true, ez = true } = {}) {
  const c = choice ?? {};
  const tile = c.tile ?? { argv: null, takesTask: false };
  const task = String(c.task ?? "").trim();
  if (!connected) return { error: `${c.machine ?? "That machine"} is not connected. Choose another machine, or connect it in Settings → Machines.` };
  if (!c.folder || !String(c.folder).startsWith("/")) return { error: "Choose a folder: a full path that starts with / or ~." };
  if (task && !tile.takesTask) return { error: "This choice can't take a first message. Pick an agent, or clear the message." };
  let argv = tile.argv ?? null;
  if (task && !argv) argv = tile.taskArgv ?? null;
  if (task && !argv) return { error: "This choice can't take a first message. Pick an agent, or clear the message." };
  const name = String(c.name ?? "").trim();
  const tab = String(c.tab ?? "").trim();
  const space = {
    machine: c.machine ?? "",
    ...(name ? { name } : {}), ...(tab ? { tab } : {}), ...(argv ? { argv } : {}), ...(task ? { task } : {}),
    ...(c.background ? { focus: false } : {}),
  };
  if (!c.branch) return { kind: "space", args: { folder: c.folder, ...space }, touch: c.repoId ?? null };

  const branch = String(c.branch).trim();
  const bad = branchError(branch);
  if (bad) return { error: bad };
  if (c.existing?.space) return { kind: "select", id: c.existing.space };
  if (c.existing?.checkout) return { kind: "space", args: { folder: c.existing.checkout, ...space }, touch: null };
  const repo = c.repo;
  if (!repo?.main) return { error: "This folder is not in a git repository, so it can't have a branch." };
  const worktree = { kind: "worktree", props: { folder: repo.main, machine: c.machine ?? "", branch, ...(tab ? { tab } : {}), ...(argv ? { argv } : {}), ...(task ? { task } : {}) } };
  if (!ez) return worktree;
  // In the background when the app would start the space just as a bare space.new does: ez's job
  // opens it (its herdr plugin) when the worktree is ready. Anything else is carried by space.new.
  const bare = !argv && !task && !name && !tab && !c.background && !c.machine;
  const made = bare
    ? { kind: "ez", args: sessionNewArgs(branch, repo.main, { background: true }), cwd: repo.main, env: ["EZ_HERDR_BACKEND=app"], background: true, space: null, toast: `Creating ${branch}` }
    : { kind: "ez", args: sessionNewArgs(branch, repo.main), cwd: repo.main, env: [], background: false, space, toast: null };
  if (repo.registered) return made;
  return { kind: "add", args: addArgs(repo.main), cwd: repo.main, next: made, fallback: worktree };
}

/** ez's last error line, without its "ez: " prefix and plugin chatter. */
export const ezError = (text, what) =>
  String(text ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("[plugin:")).at(-1)?.replace(/^ez: /, "") || `${what} failed.`;

/** The worktree path `ez session new --json` reports. */
export function madePath(stdout) {
  try {
    const m = JSON.parse(stdout);
    return str(m?.path) ?? str(m?.worktree) ?? str(m?.repo?.path);
  } catch {
    return null;
  }
}

/** Moves a card index by `by` in a two-column grid (±1: next/previous card, ±2: row), clamped. */
export const moveCard = (at, by, n) => (n ? Math.max(0, Math.min(n - 1, at + by)) : 0);
