// fr (the agent session search): its arguments and JSON, the preview's turns, and merging answers
// from several machines. Pure: callers run `fr` (on each machine) and hand the output in.
//
// Parsers never throw. Output that can't be read gives an empty result that carries the reason
// (`parseError(result)`, as ez's do).

import { parseError } from "./ez.js";
import { repoGroup } from "./worktrees.js";

export { parseError };

const failed = (/** @type {any} */ empty, /** @type {string} */ error) => {
  if (Array.isArray(empty)) return Object.defineProperty(empty, "error", { value: error, enumerable: false });
  return { ...empty, error };
};

const snippet = (/** @type {any} */ stdout) => String(stdout ?? "").trim().split("\n").find((l) => l.trim())?.trim().slice(0, 200) || "no output";

/** fr's JSON object, or the reason there is none. */
function read(/** @type {any} */ stdout) {
  let out;
  try {
    out = JSON.parse(String(stdout ?? ""));
  } catch {
    return { error: `fr: not JSON (${snippet(stdout)})` };
  }
  if (!out || typeof out !== "object" || Array.isArray(out)) return { error: "fr: unexpected output" };
  return { out };
}

/** Rows a search asks fr for; the list is a ranked top, not every session. */
export const LIMIT = 150;

/** fr's dark-theme color for the agents it knows; others take the theme's accent. */
export const AGENT_COLOR = {
  antigravity: "#4285f4", claude: "#e87b35", codex: "#00a67e", hermes: "#ffbf00", kimi: "#38bdf8",
};

/** The query fr sees: the typed text plus the chosen account (`account:` is fr's keyword). */
export function frQuery(text, account) {
  const q = String(text ?? "").trim();
  return account ? `${q} account:${account}`.trim() : q;
}

/**
 * fr arguments for a ranked page of sessions. The index is served as it is (--no-refresh),
 * so typing stays instant; `refreshArgs` updates it once per open.
 */
export function searchArgs(text, { account = null, agent = null, offset = 0, limit = LIMIT, snippet = false } = {}) {
  const args = ["--json", "--no-refresh", "--limit", String(limit)];
  if (offset) args.push("--offset", String(offset));
  if (agent) args.push("--agent", agent);
  if (snippet) args.push("--snippet");
  const q = frQuery(text, account);
  if (q) args.push(q);
  return args;
}

/** Scans for new and changed sessions, returning nothing worth reading. */
export const refreshArgs = () => ["--json", "--limit", "1"];

/** Days a closed conversation stays in the Chats list at first; "Show more" widens it. */
export const RECENT_DAYS = 14;

/**
 * fr arguments for every session whose last turn is within `days` days (fr's `date:<Nd`), with
 * nothing filtered out (all agents, folders and accounts). Served from the index as it is
 * (--no-refresh, about 0.02 s): run `refreshArgs()` first, separately and at most about once a minute.
 * Parse with `parseSessions`. `days` is a whole number of at least 1 (RECENT_DAYS when unusable).
 * @param {number} [days]
 */
export function recentArgs(days = RECENT_DAYS) {
  const n = Number.isFinite(days) && days >= 1 ? Math.floor(days) : RECENT_DAYS;
  return ["--json", "--no-refresh", "--all", `date:<${n}d`];
}

/** Repos one scoped search covers; the rest are reported as `extra` (a chip shows "+N"). */
export const SCOPE_REPOS = 8;

/**
 * fr arguments for a search limited to a card (`card.scope`): one search per repo, the typed text plus
 * fr's `dir:<repo name>` (a substring match, so worktrees `.ez/<repo>/<branch>` and `<repo>/.claude/worktrees/<x>`
 * are found, and so are look-alikes such as `drift-tools` for `drift`: filter the results with `inScope`).
 * No date limit. At most `SCOPE_REPOS` repos are searched; `extra` holds the rest (`{ repos, names }`, or null),
 * searched when the caller asks again with them as the scope. Merge the answers by recency.
 * `opts` are `searchArgs`' (account, agent, offset, limit, snippet).
 * @param {{ repos: string[], names: string[] } | null | undefined} scope
 * @param {string} text
 * @param {Parameters<typeof searchArgs>[1]} [opts]
 * @returns {{ queries: string[][], extra: { repos: string[], names: string[] } | null }}
 */
export function scopeQueries(scope, text, opts = {}) {
  const repos = scope?.repos ?? [];
  const names = repos.map((_, i) => scope?.names?.[i] || repos[i].split("/").filter(Boolean).pop() || repos[i]);
  const seen = new Set();
  const pairs = repos.map((r, i) => ({ r, n: names[i] })).filter((p) => p.r && !seen.has(p.r) && seen.add(p.r));
  const used = pairs.slice(0, SCOPE_REPOS);
  const rest = pairs.slice(SCOPE_REPOS);
  const t = String(text ?? "").trim();
  return {
    queries: used.map((p) => searchArgs(`dir:${p.n} ${t}`.trim(), opts)),
    extra: rest.length ? { repos: rest.map((p) => p.r), names: rest.map((p) => p.n) } : null,
  };
}

/**
 * Whether an fr session belongs to a scope: its folder's repo key (`repoGroup`, as the Chats list groups
 * it: `repoOf` is git's common dir for a folder that exists, else the worktree path rules) is one of
 * `scope.repos`. No scope: everything is in. Exact keys, so `drift-tools` is not `drift`.
 * @param {{ directory?: string } | null | undefined} session
 * @param {{ repos: string[] } | null | undefined} scope
 * @param {((folder: string) => string | null | undefined) | undefined} [repoOf]
 */
export function inScope(session, scope, repoOf) {
  if (!scope) return true;
  return (scope.repos ?? []).includes(repoGroup(session?.directory, repoOf).key);
}

/** The sessions of fr's JSON output. Unreadable output: `[]` with `parseError(result)` set. */
export function parseSessions(stdout) {
  const r = read(stdout);
  if (!r.out) return failed([], r.error);
  if (!Array.isArray(r.out.sessions)) {
    return failed([], typeof r.out.error === "string" && r.out.error ? `fr: ${r.out.error}` : "fr: no sessions in the output");
  }
  return r.out.sessions;
}

/** fr's count of every match (its meta.total), or null. A number can't carry a reason: for why
 *  it is null, see `parseTotalError`. */
export function parseTotal(stdout) {
  const total = read(stdout).out?.meta?.total;
  return Number.isInteger(total) ? total : null;
}

/** The reason `parseTotal(stdout)` is null, or null when it reads. */
export function parseTotalError(stdout) {
  const r = read(stdout);
  if (!r.out) return r.error;
  return Number.isInteger(r.out.meta?.total) ? null : "fr: no total in the output";
}

/** Every session, light enough to read once per open for the filter chips. */
export const allArgs = () => ["--json", "--no-refresh", "--all"];

/** A session's account as fr shows it: its `account_label` (the default store's is the email
 *  it's logged in as), else worked out from the account. "" without an account. */
export const sessionAccount = (s) => (s?.account ? s.account_label || accountLabel(s.account) : "");

/** The account labels and agents among sessions, in first-seen order, for the filter chips.
 *  A chip filters by label (`account:<label>`), so one label covers every store it names. */
export function facets(sessions) {
  const accounts = [];
  const agents = [];
  for (const s of sessions) {
    const account = sessionAccount(s);
    if (account && !accounts.includes(account)) accounts.push(account);
    if (s.agent && !agents.includes(s.agent)) agents.push(s.agent);
  }
  return { accounts, agents };
}

/** Mail providers whose addresses are labelled by their local part alone (fr's list). */
const PERSONAL_MAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com",
  "mac.com", "yahoo.com", "proton.me", "protonmail.com", "pm.me", "aol.com", "gmx.com", "fastmail.com",
]);

/** An account's short name, as fr labels it: "default", the local part of a personal mail
 *  address (me@gmail.com is "me"), else the whole address (me@corp.io). */
export function accountLabel(account) {
  const a = String(account ?? "");
  const at = a.lastIndexOf("@");
  return at > 0 && PERSONAL_MAIL.has(a.slice(at + 1).toLowerCase()) ? a.slice(0, at) : a;
}

/** The app's icon for an agent (a path in the app's home folder, as programs.json has it);
 *  `tint`: a one-color glyph drawn with svg() in the agent's color, else image(). */
export const AGENT_ICON = {
  antigravity: { icon: "icons/antigravity.svg", tint: false },
  claude: { icon: "icons/claude.svg", tint: false },
  codex: { icon: "icons/codex.svg", tint: false },
  "copilot-cli": { icon: "icons/copilot.svg", tint: true },
  "copilot-vscode": { icon: "icons/copilot.svg", tint: true },
  crush: { icon: "icons/crush.svg", tint: false },
  cursor: { icon: "icons/cursor.svg", tint: true },
  grok: { icon: "icons/grok.svg", tint: true },
  hermes: { icon: "icons/hermes.svg", tint: true },
  kimi: { icon: "icons/kimi.svg", tint: false },
  opencode: { icon: "icons/opencode.svg", tint: true },
  pi: { icon: "icons/pi.svg", tint: true },
};

/**
 * Short names for directories, as fr's list shows them: each its last folder, with folders
 * before it added one at a time while another directory would end the same way (~/a/api and
 * ~/b/api are a/api and b/api). Under home, ~ counts as the first folder; a name that needs
 * the whole path keeps its leading /. A Map from directory to name.
 */
export function shortDirectories(directories, home = "") {
  const paths = [];
  for (const dir of directories) {
    if (paths.some((p) => p.dir === dir)) continue;
    const shown = tilde(dir, home);
    paths.push({ dir, parts: shown.split("/").filter(Boolean), depth: 1 });
  }
  const tail = (p) => p.parts.slice(Math.max(0, p.parts.length - p.depth)).join("/");
  for (let deepened = true; deepened;) {
    const counts = new Map();
    for (const p of paths) counts.set(tail(p), (counts.get(tail(p)) ?? 0) + 1);
    deepened = false;
    for (const p of paths) {
      if (counts.get(tail(p)) > 1 && p.depth < p.parts.length) {
        p.depth += 1;
        deepened = true;
      }
    }
  }
  return new Map(paths.map((p) => {
    let name;
    if (!p.dir) name = "";
    else if (!p.parts.length) name = "/";
    else if (p.depth >= p.parts.length && p.dir.startsWith("/") && !tilde(p.dir, home).startsWith("~")) name = `/${p.parts.join("/")}`;
    else name = tail(p);
    return [p.dir, name];
  }));
}

/** Steps through [null, ...list] (null: all) by `by`, wrapping. */
export function cycle(list, current, by = 1) {
  const all = [null, ...list];
  const at = Math.max(0, all.indexOf(current));
  return all[(at + by + all.length) % all.length];
}

/** "now", "5m", "3h", "2d", "6w", "4mo", "1y" from an ISO time. */
export function ago(timestamp, now = Date.now()) {
  const t = Date.parse(timestamp);
  if (Number.isNaN(t)) return "";
  const m = Math.max(0, Math.floor((now - t) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 14) return `${d}d`;
  if (d < 60) return `${Math.floor(d / 7)}w`;
  if (d < 365) return `${Math.floor(d / 30)}mo`;
  return `${Math.floor(d / 365)}y`;
}

export const tilde = (p, home) => (home && p?.startsWith(home) ? `~${p.slice(home.length)}` : p || "");

/**
 * fr's snippet as turns: a user turn starts with "» ", an agent turn with two spaces. fr marks
 * only a message's first paragraph, so an unmarked paragraph continues the turn before it;
 * "..." (where fr cut the text) and text before any turn are "other".
 */
export function turns(snippet) {
  const out = [];
  // fr marks a cut with a "..." line at the start or end, inside the first or last turn.
  const text = String(snippet ?? "").replace(/^\.\.\.\n/, "...\n\n").replace(/\n\.\.\.$/, "\n\n...");
  for (const block of text.split("\n\n")) {
    if (!block.trim()) continue;
    if (block.trimStart().startsWith("» ")) {
      out.push({ role: "user", text: block.trimStart().split("\n").map((l) => l.replace(/^» /, "")).join("\n") });
    } else if (block.startsWith("  ")) {
      out.push({ role: "agent", text: block.split("\n").map((l) => l.replace(/^ {2}/, "")).join("\n") });
    } else if (block !== "..." && out.length && out[out.length - 1].role !== "other") {
      out[out.length - 1].text += `\n\n${block}`;
    } else out.push({ role: "other", text: block });
  }
  return out;
}

/** Search words of a query (what the preview highlights), lowercased, without keywords. */
export function terms(text) {
  return String(text ?? "")
    .split(/\s+/)
    .filter((w) => w && !/^-?(agent|dir|date|account):/i.test(w))
    .map((w) => w.toLowerCase());
}

/** [start, end) of every case-insensitive match of `words` in text, in order, not overlapping. */
export function hits(text, words) {
  const lower = String(text ?? "").toLowerCase();
  const ws = (words ?? []).filter(Boolean);
  const out = [];
  let i = 0;
  for (;;) {
    let at = -1;
    let len = 0;
    for (const w of ws) {
      const j = lower.indexOf(w, i);
      if (j !== -1 && (at === -1 || j < at || (j === at && w.length > len))) {
        at = j;
        len = w.length;
      }
    }
    if (at === -1) return out;
    out.push([at, at + len]);
    i = at + len;
  }
}


/** The key for a session in caches and routes: two machines can hold the same id after a copy. */
export const sessionKey = (machine, id) => `${machine ?? ""}\u0000${id}`;

/**
 * Combines each machine's answer into one list. Every session gets `machine`. With query text the
 * lists keep fr's rank and interleave by rank position (each machine's first, then second, ...),
 * ties by newer time; without, newest first. `total` adds up; a machine that has not answered is
 * absent, so merge again when it does.
 * @param {{ machine: string, sessions?: any[], total?: number | null }[]} results
 * @param {{ query?: string }} [opts]
 */
export function mergeMachines(results, { query = "" } = {}) {
  const time = (s) => {
    const t = Date.parse(s?.timestamp);
    return Number.isNaN(t) ? 0 : t;
  };
  const ranked = [];
  let total = 0;
  for (const { machine, sessions, total: n } of results ?? []) {
    const list = Array.isArray(sessions) ? sessions : [];
    list.forEach((s, rank) => ranked.push({ session: { ...s, machine }, rank }));
    total += Number.isInteger(n) ? n : list.length;
  }
  const byTime = (a, b) => time(b.session) - time(a.session);
  ranked.sort(String(query ?? "").trim() ? (a, b) => a.rank - b.rank || byTime(a, b) : byTime);
  return { sessions: ranked.map((r) => r.session), total };
}
