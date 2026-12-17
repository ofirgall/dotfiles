// Worktree spaces: an agent that went to work in another git worktree than its space's (Claude
// Code's EnterWorktree, `claude --worktree`, a `cd` into a checkout) gets its tab moved into a
// space for that worktree, which hangs under the space it started in. Pure: main.js supplies
// the app's data and does the moving.

const base = (path) => String(path).replace(/\/+$/, "").split("/").pop();

/**
 * dropNesting(nodes, from, onto, under) -> { parent: string | false } | null
 *
 * nodes: the tree's space nodes ({ id, depth, parent }), as drawn.
 * under (dropped on the right side of the row): `from` hangs under `onto` itself ({ parent: onto }),
 * unless it is there already or `onto` is inside it (null: nothing happens).
 * Otherwise `from` dropped on a nested row joins that row's parent ({ parent: id }), unless it is
 * already there or that would hang it under itself; a nested space dropped on a top-level row of
 * another group leaves its nesting ({ parent: false }). Anything else is a plain reorder (null).
 */
export function dropNesting(nodes, from, onto, under = false) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const a = byId.get(from), b = byId.get(onto);
  if (!a || !b || from === onto) return null;
  const chain = (n) => {
    const out = [n.id];
    while (n.parent && byId.has(n.parent) && !out.includes(n.parent)) { n = byId.get(n.parent); out.push(n.id); }
    return out;
  };
  if (under) return a.parent === onto || chain(b).includes(from) ? null : { parent: onto };
  if (b.depth > 0) {
    if (a.depth > 0 && a.parent === b.parent) return null;
    if (chain(b).includes(from)) return null;
    return { parent: b.parent };
  }
  if (a.depth > 0 && chain(a).at(-1) !== b.id) return { parent: false };
  return null;
}
// An agent's own folder from its `hc get --json`: Claude's claude.cwd label (herdr-transcript.sh)
// while Claude runs there, since EnterWorktree moves Claude without a chdir and the process's
// folder stays behind; else the foreground program's folder.
export function programFolder(t) {
  const fg = t?.foreground, label = t?.labels?.["claude.cwd"];
  const claude = /(^|\/)claude$/.test(fg?.argv?.[0] ?? "");
  return (claude && label) || fg?.cwd || "";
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
 * Move = { key, address, from, tab, tabName, terminals, top, name, into, parent }: move tab `tab`
 * (its `terminals`, in pane order) out of space `from` into space `into` (an existing space for
 * that worktree) or, when null, a new space named `name` under `parent` (null: at the top).
 *
 * A tab moves only when every agent in it works in that same worktree, the worktree belongs
 * to the space's repo and is not the space's own checkout, and the space is on this computer.
 * `anyRepo` (the right-click menu's detection) drops the same-repo rule: a worktree of another
 * repo goes to the space open there, else to a new one under that repo's space, else at the top.
 */
export function planWorktreeMoves({ spaces = [], panes = [], agents = [], agentGit, spaceGit, done = new Set(), anyRepo = false }) {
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
    if (!g || !g.top || (sg?.top && g.top === sg.top)) continue;
    const sameRepo = Boolean(sg?.top) && g.repo === sg.repo;
    if (!sameRepo && !anyRepo) continue;
    const key = moveKey(a.address, g.top);
    if (done.has(key)) continue;
    // Every agent of the tab must be over there too (a tab holding two agents in two checkouts stays).
    if (!byTab.get(a.tab).every((x) => x.space === a.space && agentGit(x)?.top === g.top)) continue;
    const terminals = panes.filter((p) => p.tab === a.tab && p.terminal).map((p) => p.terminal);
    if (!terminals.includes(a.address)) continue;
    const into = spaces.find((x) => x.id !== s.id && !x.machine && spaceGit(x)?.top === g.top)?.id ?? null;
    // A new space hangs under the one it came from, or (another repo) under a space of its own repo.
    const parent = sameRepo ? s.id : (spaces.find((x) => x.id !== s.id && !x.machine && spaceGit(x)?.repo === g.repo)?.id ?? null);
    const tab = (s.tabs ?? []).find((t) => t.id === a.tab);
    planned.add(a.tab);
    out.push({
      key, address: a.address, from: s.id, tab: a.tab, tabName: tab?.named ? tab.name : null,
      terminals, top: g.top, name: base(g.top), into, parent,
    });
  }
  return out;
}
