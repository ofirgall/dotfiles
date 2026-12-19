// The Chats list: every conversation (agent session) of every machine, joined from running
// terminals and fr's session index, organised by the `herdr.conversations` document into cards
// (Pinned, repo and user groups, Archived) and numbered for ctrl+N. Pure and deterministic: the
// same input gives identical output, whatever order the input lists are in. The desktop and
// the phone call `build()` and only draw its result.
//
// Inputs come from the callers: the terminals (`terminals()` / `hc ls`), fr's sessions
// (`fr.recentArgs`, `fr.parseSessions`), fork lineage rows (`lineage.parseForks`), the document value
// (`docs.pick`) and `repoOf`, the one thing that needs git (the clients run it, with a cache).

import { chatKey, chatsOf, chatGroupsOf, isAutoGroup, autoGroupId, parseChatKey } from "./conversations-doc.js";
import { RECENT_DAYS, sessionAccount } from "./fr.js";
import { statusSummary, mostUrgent } from "./status.js";
import { goneWorktree, repoGroup } from "./worktrees.js";

export { RECENT_DAYS, repoGroup };

/** Closed conversations each "Show more" step reveals (clients add it to `more`); none show before the first. */
export const PER_GROUP = 10;
/** Running conversations that get a ctrl+N number. */
export const MAX_NUMBER = 10;

const DAY = 86400000;
const SEP = "\u0000";

/**
 * @typedef {object} Repo
 * @property {string} key  the repo's main folder (the same for all of its worktrees), the card's identity
 * @property {string} name the repo's name
 */

/**
 * @typedef {object} MachineInput
 * @property {string} name         the machine's name (as the app and the document placement know it)
 * @property {boolean} [online]    default true. Offline: pass the last data received; its rows are greyed and get no numbers
 * @property {any[]} [terminals]   that machine's terminals: `{ address, status?, title?, labels?, session?: { agent, id }, folder?, program? }`;
 *                                 an agent terminal is one with a `session`, or `program.agent`, or `agent` set
 * @property {any[]} [sessions]    that machine's fr sessions (`fr.parseSessions`): `{ id, agent, title, directory, timestamp, message_count, resume_command, account, ... }`
 * @property {any[]} [lineage]     `lineage.parseForks(tsv)` rows of that machine
 * @property {any} [doc]           that machine's `herdr.conversations` value (null: nothing organised yet)
 * @property {(folder: string) => string | null | undefined} [repoOf]
 *                                 the folder's git common dir or main checkout, for folders that exist (the clients run git and cache it);
 *                                 null or missing: `repoGroup`'s path rule decides
 */

/**
 * One conversation row.
 * @typedef {object} ChatRow
 * @property {"chat"} kind
 * @property {string} id           unique across machines (`<machine>\0<key>`); use it as the row's identity
 * @property {string} key          `<agent>:<session id>` (the document's key), or `terminal:<address>` for an agent with no session
 * @property {string} machine
 * @property {string} agent        "claude", "codex", ...
 * @property {string | null} sessionId  null for a terminal-keyed row
 * @property {string} title        the shown name: the document's title, else fr's, else the terminal's
 * @property {string | null} custom     the document's title for it (what Rename edits), or null
 * @property {string} folder       where it ran ("" when unknown)
 * @property {Repo} repo
 * @property {number} at           last turn (ms); a running chat fr does not know yet counts as `now`
 * @property {number} messages
 * @property {boolean} running     a terminal runs it now
 * @property {string | null} terminal   the running terminal's address (the first, by address)
 * @property {string[]} terminals       every terminal running it
 * @property {string | null} status     the running agent's most urgent status ("blocked" | "working" | "done" | "idle" | ...)
 * @property {number | null} pinned     pin time (ms)
 * @property {number | null} archived   archive mark (ms); an archived running chat still lists in its group
 * @property {string | null} parent     key of the chat it hangs under, null for a top-level row
 * @property {string | null} forkOf     key of the chat it was forked from (lineage), shown even when a manual parent overrides it
 * @property {number} depth        0 for top-level, 1 under a parent, ...
 * @property {number} children     rows nested directly under it in the list (hidden closed ones included)
 * @property {boolean} organisable false for a terminal-keyed row: no pin, group, nesting, archive, title
 * @property {boolean} offline     its machine is unreachable: greyed, no open or resume
 * @property {number | null} number     the ctrl+N number (1..10), running chats of online machines only
 * @property {string} cardId       the card the row is in
 * @property {any | null} session  fr's session (for `resume.plan`: `resume_command`, `directory`, ...), null when fr does not list it
 * @property {string} account      fr's account label ("" without one)
 */

/**
 * The "Show N more" row at the end of a card.
 * @typedef {object} MoreRow
 * @property {"more"} kind
 * @property {string} id
 * @property {string} machine
 * @property {string} cardId
 * @property {number} hidden     closed conversations not shown yet
 */

/**
 * The "Show less" row, after "Show N more": it hides every revealed closed conversation (clients set `more[cardId] = 0`).
 * @typedef {object} LessRow
 * @property {"less"} kind
 * @property {string} id
 * @property {string} machine
 * @property {string} cardId
 * @property {number} shown      closed conversations shown now
 */

/**
 * Where a card's search looks: repo keys (`repoGroup(...).key`) and their display names, index for index.
 * @typedef {{ repos: string[], names: string[] }} CardScope
 */

/**
 * @typedef {object} Card
 * @property {string} id            `<machine>\0<group id>`; `<machine>\0pinned` and `<machine>\0archived` for the two fixed cards
 * @property {string} machine
 * @property {"pinned" | "repo" | "group" | "archived"} kind  repo: an automatic group; group: one of the person's
 * @property {string | null} group  the group id: `repo:<repo folder>` or `g-…`; null for pinned and archived
 * @property {string} title
 * @property {string | null} sub    the repo's folder for a repo card (to tell two repos of one name apart), else null
 * @property {(ChatRow | MoreRow | LessRow)[]} rows  top to bottom, children right after their parent (`depth`), then "Show more" and "Show less"
 * @property {CardScope | null} scope  repo card: its repo; user group: the repos of all its chats (hidden ones too); pinned and archived: null
 * @property {boolean} folded       minimized (or Archived) and not opened: draw the header only
 * @property {boolean} minimized    the document's flag of the group
 * @property {boolean} offline
 * @property {{ running: number, closed: number, total: number, status: { status: string, count: number }[] }} counts  over every chat of the card, folded or paged out too
 */

/**
 * @typedef {object} BuildResult
 * @property {Card[]} cards          per machine in input order: Pinned, groups, Archived (empty cards left out, except the person's groups)
 * @property {Map<number, ChatRow>} index  ctrl+N number -> row
 * @property {{ name: string, online: boolean }[]} machines
 */

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ts = (v) => { const t = Date.parse(v); return Number.isNaN(t) ? null : t; };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Sibling order: manual order first (ascending), then the most recent turn, then the key.
const sibling = (a, b) => {
  const ao = a.order, bo = b.order;
  if (ao !== null && bo !== null && ao !== bo) return ao - bo;
  if ((ao === null) !== (bo === null)) return ao === null ? 1 : -1;
  return (b.at - a.at) || cmp(a.key, b.key);
};

/**
 * Joins one machine's terminals and fr sessions into chats (not yet organised).
 * @param {MachineInput} m
 * @param {number} now
 */
function gather(m, now) {
  const chats = new Map();
  const doc = chatsOf(m.doc);
  const sessions = [...(m.sessions ?? [])].filter((s) => s && s.id && s.agent).sort((a, b) => cmp(chatKey(a.agent, a.id), chatKey(b.agent, b.id)) || ((ts(b.timestamp) ?? 0) - (ts(a.timestamp) ?? 0)));
  for (const s of sessions) {
    const key = chatKey(s.agent, s.id);
    if (chats.has(key)) continue; // the newest of a repeated id
    chats.set(key, { key, agent: s.agent, sessionId: s.id, fr: s, title: typeof s.title === "string" ? s.title : "", folder: s.directory || "", at: ts(s.timestamp) ?? 0, messages: Number(s.message_count) || 0, terminals: [], statuses: [], forkLabel: null, termTitle: "" });
  }
  const terms = [...(m.terminals ?? [])].filter((t) => t && t.address).sort((a, b) => cmp(String(a.address), String(b.address)));
  for (const t of terms) {
    const s = t.session && t.session.agent && t.session.id ? t.session : null;
    if (!s && !(t.program?.agent === true || t.agent)) continue;
    const key = s ? chatKey(s.agent, s.id) : `terminal:${t.address}`;
    let c = chats.get(key);
    if (!c) {
      c = { key, agent: s ? s.agent : String(t.program?.key ?? (typeof t.agent === "string" ? t.agent : "agent")), sessionId: s ? s.id : null, fr: null, title: "", folder: "", at: 0, messages: 0, terminals: [], statuses: [], forkLabel: null, termTitle: "" };
      chats.set(key, c);
    }
    c.terminals.push(String(t.address));
    if (t.status) c.statuses.push(String(t.status));
    if (!c.folder) c.folder = String(t.folder ?? t.cwd ?? t.labels?.["claude.cwd"] ?? "");
    if (!c.termTitle) c.termTitle = String(t.title ?? t.name ?? "");
    const fork = t.labels?.["claude.forked_from"];
    if (typeof fork === "string" && fork && !c.forkLabel) c.forkLabel = fork;
  }
  for (const c of chats.values()) {
    c.running = c.terminals.length > 0;
    if (c.running && !c.fr) c.at = now;
    c.organisable = parseChatKey(c.key) !== null && c.key.indexOf("terminal:") !== 0;
    c.doc = c.organisable ? doc.get(c.key) ?? null : null;
  }
  return chats;
}

/**
 * The running chats of online machines in list order, as the cards draw them (beyond the ten that
 * get a ctrl+N number too): what next/previous chat keys step through. Skips offline machines.
 * @param {Card[]} cards  `build().cards`
 * @returns {ChatRow[]}
 */
export function runningOrder(cards) {
  const out = [];
  for (const card of cards ?? []) for (const r of card.rows) if (r.kind === "chat" && r.running && !r.offline && r.terminal) out.push(r);
  return out;
}

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");

/**
 * Whether a row's folder is a worktree of its repo rather than the main checkout: a folder outside
 * the repo's main folder (git's linked worktrees, ez's `.ez/<repo>/<branch>`), or a path-rule worktree
 * inside it (`<repo>/.claude/worktrees/<x>`). A subfolder of the main checkout is not one. Without
 * a folder or a repo: false.
 * @param {ChatRow} row
 */
function isWorktreeRow(row) {
  const folder = norm(row.folder), main = norm(row.repo?.key);
  if (!folder || !main) return false;
  if (goneWorktree(folder)) return true;
  return folder !== main && !folder.startsWith(main + "/");
}

/**
 * One pill of the card strip.
 * @typedef {object} StripChat
 * @property {string} id        the row's id
 * @property {string} key       the row's chat key
 * @property {number | null} index  the row's ctrl+N number (1..10), null past ten
 * @property {string} title
 * @property {string | null} status
 * @property {string} terminal  the terminal to focus
 * @property {boolean} worktree the chat runs in a worktree of its repo, not the main checkout
 */

/**
 * The window's tab strip in Chats mode: the running, online chats of the card that holds the focused
 * terminal's chat, in the card's drawn order (nested rows right after their parent). `focusedTerminal`
 * is a terminal address (a row matches by `terminal` or any of `terminals`); addresses are not
 * unique across machines, so the first card holding it wins. null when no running online chat row
 * runs that terminal (a shell, an unlisted agent, an offline machine, nothing focused). The Archived
 * card is skipped: an archived chat is closed by definition (a running chat stays in its group), so
 * it has no pills. A row running in several terminals is one pill, on its first terminal.
 * @param {Card[]} cards  `build().cards`
 * @param {string | null | undefined} focusedTerminal
 * @returns {{ card: { id: string, title: string, kind: Card["kind"], machine: string }, chats: StripChat[] } | null}
 */
export function cardStrip(cards, focusedTerminal) {
  if (focusedTerminal == null || focusedTerminal === "") return null;
  const at = String(focusedTerminal);
  /** @param {Card["rows"][number]} r @returns {r is ChatRow} */
  const live = (r) => r.kind === "chat" && r.running && !r.offline && !!r.terminal;
  for (const card of cards ?? []) {
    if (card.kind === "archived") continue;
    const rows = card.rows.filter(live);
    if (!rows.some((r) => r.terminal === at || r.terminals?.includes(at))) continue;
    return {
      card: { id: card.id, title: card.title, kind: card.kind, machine: card.machine },
      chats: rows.map((r) => ({ id: r.id, key: r.key, index: r.number ?? null, title: r.title, status: r.status, terminal: r.terminal, worktree: isWorktreeRow(r) })),
    };
  }
  return null;
}

/**
 * The next (`dir` 1) or previous (`dir` -1) entry of `order`, wrapping. Nothing focused (null, or not in
 * the list): next is the first, previous the last. `same(a, b)` compares entries (default `===`);
 * `focused` is an entry or whatever `same` accepts. An empty list gives null.
 * @template T
 * @param {T[]} order
 * @param {any} focused
 * @param {number} dir  1 or -1
 * @param {(a: T, b: any) => boolean} [same]
 * @returns {T | null}
 */
export function stepChats(order, focused, dir, same = (a, b) => a === b) {
  const n = order?.length ?? 0;
  if (!n) return null;
  const at = focused == null ? -1 : order.findIndex((e) => same(e, focused));
  if (at < 0) return dir < 0 ? order[n - 1] : order[0];
  return order[(at + (dir < 0 ? -1 : 1) + n) % n];
}

/**
 * Builds the Chats list.
 *
 * `machines` in the order to show them (usually the local machine first). `now`: ms, the caller's
 * clock. `days`: how far back closed conversations are listed (RECENT_DAYS; pass the same value
 * the sessions were fetched with, widened by "Show more" steps). `expanded`: ids of the cards the
 * person opened (a minimized group, Archived). `more`: card id -> how many closed conversations
 * are revealed (the "Show more" state; none before the first step). The caller keeps both and passes them in.
 *
 * Per machine (a group never mixes machines) the cards are: Pinned, the groups in the document's
 * order, the other automatic groups by most recent activity, then Archived (folded, with its
 * count). Running conversations are numbered 1..10 in that order across machines, folded cards
 * included; offline machines and closed conversations get no number.
 * @param {{ machines: MachineInput[], now: number, days?: number, expanded?: Iterable<string>, more?: Record<string, number> | Map<string, number> }} input
 * @returns {BuildResult}
 */
export function build({ machines, now, days = RECENT_DAYS, expanded = [], more = {} }) {
  const open = new Set(expanded);
  const moreOf = (id) => (more instanceof Map ? more.get(id) : more?.[id]) || 0;
  /** @type {Card[]} */
  const cards = [];
  for (const m of machines ?? []) cards.push(...buildMachine(m, { now, days, open, moreOf }));

  const index = new Map();
  let n = 0;
  for (const card of cards) {
    for (const r of card.rows) {
      if (r.kind !== "chat" || !r.running || r.offline) continue;
      if (n >= MAX_NUMBER) continue;
      r.number = ++n;
      index.set(n, r);
    }
  }
  return { cards, index, machines: (machines ?? []).map((m) => ({ name: m.name, online: m.online !== false })) };
}

function buildMachine(m, { now, days, open, moreOf }) {
  const machine = String(m.name ?? "");
  const online = m.online !== false;
  const doc = chatsOf(m.doc);
  const docGroups = chatGroupsOf(m.doc);
  const cardId = (g) => `${machine}${SEP}${g}`;

  const all = gather(m, now);
  const cutoff = now - days * DAY;
  // In the list: running, pinned, or last turn within the window.
  const keys = [...all.keys()].sort();
  const listed = keys.filter((k) => {
    const c = all.get(k);
    return c.running || num(c.doc?.pinned) !== null || c.at >= cutoff;
  });
  const isArchived = (c) => !c.running && num(c.doc?.archived) !== null;
  const active = new Set(listed.filter((k) => !isArchived(all.get(k))));
  const archivedKeys = listed.filter((k) => isArchived(all.get(k)));

  // Fork lineage: child key -> parent key.
  const forks = new Map();
  for (const r of m.lineage ?? []) if (r?.child && r?.parent && !forks.has(r.child)) forks.set(r.child, r.parent);

  // Parent of each active chat: the document's `root` detaches, its `parent` overrides the fork.
  const parent = new Map();
  const forkOf = new Map();
  for (const k of active) {
    const c = all.get(k);
    const fp = c.sessionId ? forks.get(c.sessionId) ?? c.forkLabel : null;
    const fk = fp ? chatKey(c.agent, fp) : null;
    if (fk && all.has(fk) && fk !== k) forkOf.set(k, fk);
    if (!c.organisable) { if (fk && active.has(fk) && fk !== k) parent.set(k, fk); continue; }
    if (c.doc?.root) continue;
    const mp = c.doc?.parent;
    if (mp && mp !== k && active.has(mp) && all.get(mp).organisable) parent.set(k, mp);
    else if (fk && fk !== k && active.has(fk)) parent.set(k, fk);
  }
  // Nesting never forms a cycle: in each cycle the link of its smallest key is cut.
  const state = new Map();
  for (const k of [...active].sort()) {
    const path = [];
    let x = k;
    while (x && state.get(x) !== 2) {
      if (state.get(x) === 1) {
        const cyc = path.slice(path.indexOf(x));
        parent.delete([...cyc].sort()[0]);
        break;
      }
      state.set(x, 1);
      path.push(x);
      x = parent.get(x);
    }
    for (const p of path) state.set(p, 2);
  }

  const repoCache = new Map();
  const repoFor = (folder) => {
    if (!repoCache.has(folder)) repoCache.set(folder, repoGroup(folder, m.repoOf));
    return repoCache.get(folder);
  };
  for (const c of all.values()) c.repo = repoFor(c.folder);

  const sort = (arr) => arr.sort(sibling);
  const entry = (k) => {
    const c = all.get(k);
    return { key: k, at: c.at, order: num(c.doc?.order) };
  };
  const kids = new Map();
  for (const [k, p] of parent) kids.set(p, [...(kids.get(p) ?? []), entry(k)]);
  for (const v of kids.values()) sort(v);
  const pinnedOf = (k) => num(all.get(k).doc?.pinned);
  const groupIds = new Set(docGroups.map((g) => g.id));

  /** @type {Map<string, any>} */
  const rowOf = new Map();
  const makeRow = (k, depth, cid) => {
    const c = all.get(k);
    const custom = c.doc?.title ?? null;
    const row = {
      kind: "chat", id: `${machine}${SEP}${k}`, key: k, machine, agent: c.agent, sessionId: c.sessionId,
      title: custom || c.title || c.termTitle || (c.sessionId ? c.sessionId.slice(0, 8) : k), custom, folder: c.folder, repo: c.repo,
      at: c.at, messages: c.messages, running: c.running, terminal: c.terminals[0] ?? null, terminals: c.terminals,
      status: c.running ? mostUrgent(c.statuses) ?? c.statuses[0] ?? null : null,
      pinned: num(c.doc?.pinned), archived: num(c.doc?.archived), parent: parent.get(k) ?? null, forkOf: forkOf.get(k) ?? null,
      depth, children: (kids.get(k) ?? []).length, organisable: c.organisable, offline: !online, number: null, cardId: cid,
      session: c.fr, account: c.fr ? sessionAccount(c.fr) : "",
    };
    rowOf.set(k, row);
    return row;
  };
  // A subtree, top-down, leaving out the pinned descendants (they are lifted to Pinned).
  const flatten = (k, depth, cid, out, up) => {
    const at = out.length;
    out.push(makeRow(k, depth, cid));
    up.push(depth === 0 ? -1 : up.stack[depth - 1]);
    up.stack[depth] = at;
    for (const ch of kids.get(k) ?? []) if (pinnedOf(ch.key) === null) flatten(ch.key, depth + 1, cid, out, up);
  };
  const subtree = (k, cid) => {
    const rows = [];
    const up = Object.assign([], { stack: [] });
    flatten(k, 0, cid, rows, up);
    return { rows, up };
  };

  const out = [];
  const counts = (rows) => {
    const chats = rows.filter((r) => r.kind === "chat");
    const running = chats.filter((r) => r.running);
    return { running: running.length, closed: chats.length - running.length, total: chats.length, status: statusSummary(running.map((r) => ({ status: r.status }))) };
  };
  // Search scope: a repo card is its repo; a user group the distinct repos of all its chats (hidden ones too).
  const scopeOf = (card, total) => {
    let repos = [];
    if (card.kind === "repo") repos = [{ key: card.sub, name: card.title }];
    else if (card.kind === "group") {
      const seen = new Map();
      for (const r of total) if (r.kind === "chat" && r.repo?.key && !seen.has(r.repo.key)) seen.set(r.repo.key, r.repo);
      repos = [...seen.values()];
    }
    return repos.length ? { repos: repos.map((r) => r.key), names: repos.map((r) => r.name) } : null;
  };
  const finish = (card, { limit = false } = {}) => {
    const total = card.rows;
    if (limit) {
      const cap = moreOf(card.id); // closed chats start behind "Show N more"
      const shown = total.map(() => false);
      let used = 0;
      total.forEach((r, i) => { if (r.running) shown[i] = true; else if (used < cap) { shown[i] = true; used++; } });
      for (let i = total.length - 1; i >= 0; i--) if (shown[i] && card.up[i] >= 0) shown[card.up[i]] = true;
      const hidden = shown.filter((s) => !s).length;
      card.rows = total.filter((_, i) => shown[i]);
      if (hidden) card.rows.push({ kind: "more", id: `${card.id}${SEP}more`, machine, cardId: card.id, hidden });
      // "Show less" while closed chats are revealed (a closed chat shown beyond the running ones)
      const revealed = card.rows.filter((r) => r.kind === "chat" && !r.running).length;
      if (cap > 0 && revealed > 0) card.rows.push({ kind: "less", id: `${card.id}${SEP}less`, machine, cardId: card.id, shown: revealed });
    }
    card.scope = scopeOf(card, total);
    delete card.up;
    card.counts = counts(total);
    card.offline = !online;
    card.folded = (card.kind === "archived" || card.minimized) && !open.has(card.id);
    return card;
  };

  // Pinned: every pinned chat at the top level, in pin order, with its unpinned descendants.
  const pinnedKeys = [...active].filter((k) => pinnedOf(k) !== null && all.get(k).organisable).sort((a, b) => pinnedOf(a) - pinnedOf(b) || cmp(a, b));
  if (pinnedKeys.length) {
    const cid = cardId("pinned");
    const rows = [];
    const up = Object.assign([], { stack: [] });
    for (const k of pinnedKeys) flatten(k, 0, cid, rows, up);
    // a pinned chat's detached parent link would draw it twice: it is a top-level row here
    for (const r of rows) if (r.depth === 0) r.parent = null;
    out.push(finish({ id: cid, machine, kind: "pinned", group: null, title: "Pinned", sub: null, rows, up, minimized: false }));
  }

  // Groups: each unpinned top-level chat is in the group of its own entry, else its repo's.
  const roots = [...active].filter((k) => !parent.has(k) && pinnedOf(k) === null).map(entry);
  const byGroup = new Map();
  const autoMeta = new Map();
  for (const r of roots) {
    const c = all.get(r.key);
    const g = c.doc?.group && groupIds.has(c.doc.group) ? c.doc.group : autoGroupId(c.repo.key);
    byGroup.set(g, [...(byGroup.get(g) ?? []), r]);
    if (isAutoGroup(g) && !autoMeta.has(g)) autoMeta.set(g, c.repo);
  }
  const groupCard = (gid) => {
    const dg = docGroups.find((g) => g.id === gid);
    const auto = isAutoGroup(gid);
    const cid = cardId(gid);
    const rows = [];
    const up = Object.assign([], { stack: [] });
    for (const r of sort(byGroup.get(gid) ?? [])) flatten(r.key, 0, cid, rows, up);
    const repo = autoMeta.get(gid);
    return { card: finish({ id: cid, machine, kind: auto ? "repo" : "group", group: gid, title: auto ? repo.name : dg.name, sub: auto ? repo.key : null, rows, up, minimized: !!dg?.minimized }, { limit: true }), latest: Math.max(0, ...rows.filter((x) => x.kind === "chat").map((x) => x.at)) };
  };
  const placed = new Set();
  // A repo card needs a running chat: one with only closed chats is not drawn (search finds them).
  const idle = (card) => card.kind === "repo" && card.counts.running === 0;
  for (const g of docGroups) {
    if (isAutoGroup(g.id) && !byGroup.has(g.id)) continue; // a placed repo group with no chats shows nothing
    placed.add(g.id);
    const { card } = groupCard(g.id);
    if (!idle(card)) out.push(card);
  }
  const rest = [...byGroup.keys()].filter((g) => !placed.has(g)).map((g) => ({ g, ...groupCard(g) })).filter((r) => !idle(r.card));
  rest.sort((a, b) => (b.latest - a.latest) || cmp(a.card.title, b.card.title) || cmp(a.g, b.g));
  for (const r of rest) out.push(r.card);

  // Archived: flat, most recently archived first.
  if (archivedKeys.length) {
    const cid = cardId("archived");
    const rows = archivedKeys.sort((a, b) => (num(all.get(b).doc.archived) - num(all.get(a).doc.archived)) || cmp(a, b)).map((k) => { const r = makeRow(k, 0, cid); r.parent = null; r.children = 0; return r; });
    out.push(finish({ id: cid, machine, kind: "archived", group: null, title: "Archived", sub: null, rows, up: rows.map(() => -1), minimized: false }));
  }
  return out;
}
