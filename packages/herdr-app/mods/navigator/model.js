// Pure logic of the navigator (a port of the TUI herdr-navigator plugin): its entries,
// fuzzy ranking, structured search and jump-back history. No imports from the app.

/** Sources in the TUI navigator's default `source_order` that exist in the app. */
export const SOURCES = ["workspace", "agent", "zoxide", "root"];
/** Tab cycles through these filters (null: everything). */
export const FILTERS = [null, ...SOURCES];
/** How strongly source order weighs in a search (the TUI's `source_priority_boost`). */
const SOURCE_BOOST = 5;
/** The roots the TUI navigator scanned (its `[[roots]]`), depth as it counted it. */
export const ROOTS = [{ path: "~/workspace", max_depth: 3 }, { path: "~/projects", max_depth: 3 }];
/** Files that make a folder under a root a project (the TUI's walk_dirs). */
export const ROOT_MARKERS = [".git", "package.json", "Cargo.toml"];
const HISTORY_MAX = 20;

export const STATUS_GLYPH = { blocked: "◉", working: "◐", idle: "●", done: "✓" };

const basename = (p) => String(p ?? "").replace(/\/+$/, "").split("/").pop() || p;
const tilde = (p, home) => (home && p?.startsWith(home) ? `~${p.slice(home.length)}` : p);
export const expand = (p, home) => (p?.startsWith("~") ? `${home}${p.slice(1)}` : p);

/**
 * The folders a root scan found, from `find <root> -maxdepth N ( -name .git -o … )`
 * output: each marker's parent, without hidden folders on the way, deduplicated.
 */
export function rootDirs(findOutput) {
  const out = new Set();
  for (const line of String(findOutput ?? "").split("\n")) {
    const p = line.trim();
    if (!p) continue;
    const dir = p.slice(0, p.lastIndexOf("/"));
    if (!dir || /\/\.[^/]/.test(dir)) continue;
    out.add(dir);
  }
  return [...out];
}

/** The `find` arguments for one root (walk_dirs: the root is level 1, so markers sit at most max_depth deep). */
export function findArgs(root, home) {
  const names = ROOT_MARKERS.flatMap((n, i) => (i ? ["-o", "-name", n] : ["-name", n]));
  return [expand(root.path, home), "-maxdepth", String(root.max_depth), "(", ...names, ")"];
}

/**
 * Every entry, in source order. An entry: { key, source, title, subtitle, path, status,
 * search, agentName, space, action: [command, args] }.
 * spaces/agents: the app's spaces() and agents(); zoxide/roots: folder lists.
 */
export function buildEntries({ spaces = [], agents = [], zoxide = [], roots = [], home = "" }) {
  const out = [];
  const local = spaces.filter((s) => !s.machine);
  const spaceFor = (path) => local.find((s) => s.folder === path);
  for (const s of spaces) {
    const tabs = s.tabs?.length ?? 0;
    out.push({
      key: `workspace:${s.id}`, source: "workspace", title: s.name,
      subtitle: [s.branch, tilde(s.folder, home), s.machine && `@${s.machine}`, `${tabs} tab${tabs === 1 ? "" : "s"}`].filter(Boolean).join("  "),
      path: s.folder, status: s.status, space: s.id, active: s.active,
      search: [s.name, s.folder, s.branch, s.machine].filter(Boolean).join(" "),
      action: ["space.select", { id: s.id }],
    });
  }
  for (const a of agents) {
    const name = a.pane_name || a.program?.name || a.app || "agent";
    const space = spaces.find((s) => s.id === a.space);
    out.push({
      key: `agent:${a.address}`, source: "agent", title: name,
      subtitle: [a.space_name, a.tab_name, a.title && a.title !== name ? a.title : null].filter(Boolean).join(" · "),
      path: space?.folder ?? "", status: a.status, space: a.space, active: a.focused,
      agentName: [name, a.app, a.program?.name].filter(Boolean).join(" "),
      search: [name, a.app, a.status, a.space_name, a.tab_name, a.title, a.address].filter(Boolean).join(" "),
      action: ["agent.focus", { terminal: a.address }],
    });
  }
  const seen = new Set();
  const dir = (source, path) => {
    if (!path || seen.has(path)) return;
    seen.add(path);
    const open = spaceFor(path);
    out.push({
      key: `${source}:${path}`, source, title: basename(path), subtitle: tilde(path, home),
      path, status: null, space: open?.id ?? null, active: false, search: path,
      // Reuse first: a folder already open as a space is focused, not opened twice.
      action: open ? ["space.select", { id: open.id }] : ["space.new", { folder: path, machine: "" }],
    });
  };
  zoxide.forEach((p) => dir("zoxide", p));
  roots.forEach((p) => dir("root", p));
  return out;
}

const BOUNDARY = /[\s/\-_.:@]/;

/**
 * An fzf-like score of `needle` as a subsequence of `hay` (case-insensitive), or null.
 * Rewards consecutive runs, word starts and an early first match; gaps cost a little.
 */
export function fuzzyScore(hay, needle) {
  const h = String(hay ?? "").toLowerCase();
  const n = String(needle ?? "").toLowerCase();
  if (!n) return 0;
  // Best of a few starting points: the greedy match from each occurrence of the first char.
  let best = null;
  for (let start = h.indexOf(n[0]); start !== -1; start = h.indexOf(n[0], start + 1)) {
    let score = 0;
    let i = start;
    let prev = -2;
    let ok = true;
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

/** Splits a query into plain terms and structured ones: `!agent`, `@status-or-space`, `/path`. */
export function parseQuery(q) {
  const out = { terms: [], agent: [], at: [], path: [] };
  for (const tok of String(q ?? "").trim().split(/\s+/).filter(Boolean)) {
    if (tok.length > 1 && tok[0] === "!") out.agent.push(tok.slice(1));
    else if (tok.length > 1 && tok[0] === "@") out.at.push(tok.slice(1));
    else if (tok.length > 1 && tok[0] === "/") out.path.push(tok.slice(1));
    else if (tok !== "@" && tok !== "!" && tok !== "/") out.terms.push(tok);
  }
  return out;
}

/** The score of an entry for a parsed query, or null when it doesn't match. */
export function matchEntry(e, q) {
  if ((q.agent.length || q.at.length) && e.source !== "agent") return null;
  let score = 0;
  for (const t of q.agent) {
    const s = fuzzyScore(e.agentName, t);
    if (s === null) return null;
    score += s;
  }
  for (const t of q.at) {
    const s = Math.max(fuzzyScore(e.status, t) ?? -Infinity, fuzzyScore(e.subtitle.split(" · ")[0], t) ?? -Infinity);
    if (s === -Infinity) return null;
    score += s;
  }
  for (const t of q.path) {
    if (!String(e.path ?? "").toLowerCase().includes(t.toLowerCase())) return null;
    score += 8;
  }
  for (const t of q.terms) {
    const title = fuzzyScore(e.title, t);
    const any = fuzzyScore(e.search, t);
    if (title === null && any === null) return null;
    score += Math.max(title === null ? -Infinity : title + 20, any ?? -Infinity);
  }
  return score;
}

/**
 * Entries to show, best first. With no query and no filter: the previous space first, then
 * marked entries, then source order. With a query: score (plus source order), then source.
 * `filter`: a source name or null; a query starting with `@` shows agents.
 */
export function rank(entries, query, { filter = null, marks = [], previous = null, limit = 200 } = {}) {
  const q = parseQuery(query);
  const want = filter ?? (String(query ?? "").trim().startsWith("@") ? "agent" : null);
  const order = (s) => SOURCES.indexOf(s);
  const pool = entries.filter((e) => !want || e.source === want);
  const marked = new Set(marks);
  const blank = !q.terms.length && !q.agent.length && !q.at.length && !q.path.length;
  if (blank) {
    const head = (e) => (!want && previous && e.key === `workspace:${previous}` ? 0 : marked.has(e.key) ? 1 : 2);
    return pool
      .map((e, i) => ({ e, i }))
      .sort((a, b) => head(a.e) - head(b.e) || order(a.e.source) - order(b.e.source) || a.i - b.i)
      .slice(0, limit)
      .map(({ e }) => e);
  }
  const boost = (s) => (SOURCES.length - order(s)) * SOURCE_BOOST;
  return pool
    .map((e, i) => ({ e, i, s: matchEntry(e, q) }))
    .filter((x) => x.s !== null)
    .map((x) => ({ ...x, s: x.s + boost(x.e.source) + (marked.has(x.e.key) ? 10 : 0) }))
    .sort((a, b) => b.s - a.s || order(a.e.source) - order(b.e.source) || a.e.title.length - b.e.title.length || a.i - b.i)
    .slice(0, limit)
    .map(({ e }) => e);
}

/** History of shown spaces, most recent first, after `active` is shown. */
export function remember(history, active) {
  if (!active || history[0] === active) return history;
  return [active, ...history.filter((id) => id !== active)].slice(0, HISTORY_MAX);
}

/** The space to jump back to: the most recent one before the shown one that still exists. */
export function previousSpace(history, spaces) {
  const ids = new Set(spaces.map((s) => s.id));
  const active = spaces.find((s) => s.active)?.id;
  return history.find((id) => id !== active && ids.has(id)) ?? null;
}

/** Toggles `key` in the marks list. */
export function toggleMark(marks, key) {
  return marks.includes(key) ? marks.filter((k) => k !== key) : [...marks, key];
}

/** The next filter for Tab (or shift-Tab with step -1). */
export function cycleFilter(filter, step = 1) {
  const i = FILTERS.indexOf(filter);
  return FILTERS[(i + step + FILTERS.length) % FILTERS.length];
}
