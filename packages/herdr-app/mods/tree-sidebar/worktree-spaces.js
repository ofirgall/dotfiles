// Worktree spaces: an agent that went to work in another git worktree than its space's (Claude
// Code's EnterWorktree, `claude --worktree`, a `cd` into a checkout) gets its tab moved into a
// space for that worktree, which hangs under the space it started in. Pure: main.js supplies
// the app's data and does the moving.

const base = (path) => String(path).replace(/\/+$/, "").split("/").pop();

/** The `ofir.space-meta` entries: space id -> { parent?, folder?, ... }. */
export function metaSpaces(meta) {
  const s = meta && typeof meta === "object" ? meta.spaces : null;
  return s && typeof s === "object" && !Array.isArray(s) ? s : {};
}

/** Space id -> the space it hangs under, from the meta doc. */
export function parentsOf(meta) {
  const out = {};
  for (const [id, v] of Object.entries(metaSpaces(meta))) if (v && typeof v.parent === "string" && v.parent) out[id] = v.parent;
  return out;
}

/** Space id -> the worktree folder it stands for, from the meta doc. */
export function foldersOf(meta) {
  const out = {};
  for (const [id, v] of Object.entries(metaSpaces(meta))) if (v && typeof v.folder === "string" && v.folder) out[id] = v.folder;
  return out;
}

/** What `doc.update` writes: the meta value with `id` hanging under `parent` for `folder`. */
export function withWorktreeSpace(value, id, parent, folder) {
  const meta = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : { v: 1 };
  meta.v ??= 1;
  meta.spaces = { ...metaSpaces(meta) };
  meta.spaces[id] = { ...(meta.spaces[id] ?? {}), parent, folder };
  return meta;
}

/** The key a move is remembered by, so it is tried once: the agent and the worktree it went to. */
export const moveKey = (address, top) => `${address}|${top}`;

/**
 * planWorktreeMoves({ spaces, panes, agents, agentGit, spaceGit, done }) -> Move[]
 *
 * spaces: spaces() (with tabs); panes: panes(); agents: agents().
 * agentGit(agent): git of the agent's own folder ({ repo, top }) or null (unknown, not a repo).
 * spaceGit(space): git of the space's place, the same shape, or null.
 * done: Set of moveKey()s already tried.
 *
 * Move = { key, address, from, tab, tabName, terminals, top, name, into }: move tab `tab` (its
 * `terminals`, in pane order) out of space `from` into space `into` (an existing space for that
 * worktree) or, when null, a new space named `name` under `from`.
 *
 * A tab moves only when every agent in it works in that same worktree, the worktree belongs
 * to the space's repo and is not the space's own checkout, and the space is on this computer.
 */
export function planWorktreeMoves({ spaces = [], panes = [], agents = [], agentGit, spaceGit, done = new Set() }) {
  const spaceById = new Map(spaces.map((s) => [s.id, s]));
  const byTab = new Map();
  for (const a of agents) (byTab.get(a.tab) ?? byTab.set(a.tab, []).get(a.tab)).push(a);
  const out = [];
  const planned = new Set();
  for (const a of agents) {
    if (planned.has(a.tab)) continue;
    const s = spaceById.get(a.space);
    if (!s || s.machine) continue;
    const g = agentGit(a), sg = spaceGit(s);
    if (!g || !sg || !g.top || !sg.top || g.repo !== sg.repo || g.top === sg.top) continue;
    const key = moveKey(a.address, g.top);
    if (done.has(key)) continue;
    // Every agent of the tab must be over there too (a tab holding two agents in two checkouts stays).
    if (!byTab.get(a.tab).every((x) => x.space === a.space && agentGit(x)?.top === g.top)) continue;
    const terminals = panes.filter((p) => p.tab === a.tab && p.terminal).map((p) => p.terminal);
    if (!terminals.includes(a.address)) continue;
    const into = spaces.find((x) => x.id !== s.id && !x.machine && spaceGit(x)?.top === g.top)?.id ?? null;
    const tab = (s.tabs ?? []).find((t) => t.id === a.tab);
    planned.add(a.tab);
    out.push({
      key, address: a.address, from: s.id, tab: a.tab, tabName: tab?.named ? tab.name : null,
      terminals, top: g.top, name: base(g.top), into,
    });
  }
  return out;
}
