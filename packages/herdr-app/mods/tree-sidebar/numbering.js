// Jump numbers, agent numbers, entry stepping and moving over the tree. Pure.
// Ported from fork sidebar.rs (space_jump_numbers, entry_for_jump_number) and
// space_agents.rs (tree_agent_order, step_sidebar_entry, move_sidebar_entry).

export const MAX_JUMP = 10;

const toSet = (s) => (s instanceof Set ? s : new Set(s || []));

/** Jump numbers by space id: "1".."9" then "0" for the tenth. Skipped spaces get none. */
export function jumpNumbers(tree, skipSet) {
  const skip = toSet(skipSet);
  const out = new Map();
  let n = 0;
  for (const s of tree) {
    if (skip.has(s.id)) continue;
    if (n >= MAX_JUMP) break;
    n += 1;
    out.set(s.id, String(n % 10));
  }
  return out;
}

/** The space id holding jump number `digit` ("0".."9" or a number 0..9), or null. */
export function spaceForJump(tree, skipSet, digit) {
  const d = String(digit);
  for (const [id, num] of jumpNumbers(tree, skipSet)) if (num === d) return id;
  return null;
}

/** Visible agents (those of expanded spaces) in tree order. */
export function visibleAgents(tree) {
  return tree.flatMap((s) => (s.expanded ? s.agents : []));
}

/** Agent numbers by address, 1-based, in tree order across all spaces. Agents of a skipped
 *  space (`skipSet`, ctrl-b -) get no number, as the space gets no jump number. */
export function agentNumbers(tree, skipSet) {
  const skip = toSet(skipSet);
  const out = new Map();
  tree.filter((s) => !skip.has(s.id)).flatMap((s) => (s.expanded ? s.agents : []))
    .forEach((a, i) => out.set(a.address, i + 1));
  return out;
}

/** The numbers drawn beside agents: "1".."9" then "0" for the tenth, as the jump keys go;
 *  the eleventh agent on gets none. */
export function agentLabels(tree, skipSet) {
  const out = new Map();
  for (const [address, n] of agentNumbers(tree, skipSet)) if (n <= MAX_JUMP) out.set(address, String(n % 10));
  return out;
}

/** Focusable rows in display order: each space, then its shown agents. */
export function entries(tree) {
  const out = [];
  for (const s of tree) {
    out.push({ kind: "space", id: s.id });
    if (s.expanded) for (const a of s.agents) out.push({ kind: "agent", address: a.address, space: s.id });
  }
  return out;
}

/**
 * The current entry: the focused shown agent, else the active space, else null.
 * `focused` ({ agent, space }) overrides what the tree's own flags say.
 */
export function currentEntry(tree, focused) {
  const list = entries(tree);
  const agent = focused ? focused.agent : visibleAgents(tree).find((a) => a.focused)?.address;
  if (agent) {
    const hit = list.find((e) => e.kind === "agent" && e.address === agent);
    if (hit) return hit;
  }
  const space = focused ? focused.space : tree.find((s) => s.active)?.id;
  if (space) return list.find((e) => e.kind === "space" && e.id === space) ?? null;
  return null;
}

const same = (a, b) => a.kind === b.kind && (a.kind === "space" ? a.id === b.id : a.address === b.address);

/**
 * The entry `dir` (1 or -1) from `current`, wrapping by default. From an agent, its own
 * space row is passed (that space is already focused). From a space whose focused agent is
 * shown (`opts.focusedAgent`), stepping starts at that agent. `agentsOnly` steps over
 * agent entries only. Returns null when there is nothing to step to.
 */
export function step(list, current, dir, opts = {}) {
  const wrap = opts.wrap !== false;
  const pool = opts.agentsOnly ? list.filter((e) => e.kind === "agent") : list;
  if (!pool.length) return null;
  let from = current;
  if (from && from.kind === "space" && opts.focusedAgent) {
    const a = list.find((e) => e.kind === "agent" && e.address === opts.focusedAgent && e.space === from.id);
    if (a) from = a;
  }
  const at = from ? list.findIndex((e) => same(e, from)) : -1;
  if (at === -1) return dir < 0 ? pool[pool.length - 1] : pool[0];
  const own = from.kind === "agent" ? from.space : null;
  const len = list.length;
  let i = at;
  for (let n = 0; n < len; n++) {
    i += dir;
    if (i < 0 || i >= len) {
      if (!wrap) return null;
      i = (i + len) % len;
    }
    const e = list[i];
    if (opts.agentsOnly && e.kind !== "agent") continue;
    if (e.kind === "space" && e.id === own) continue;
    if (same(e, from)) return opts.agentsOnly ? e : null;
    return e;
  }
  return null;
}

// A space's block: it and, when it leads a worktree group, its worktrees.
const blockOf = (tree, id) => {
  const at = tree.findIndex((s) => s.id === id);
  if (at === -1) return null;
  let start = at;
  while (start > 0 && tree[start].depth >= 1) start -= 1;
  let end = start + 1;
  while (end < tree.length && tree[end].depth >= 1) end += 1;
  return { start, end }; // [start, end)
};

/**
 * What moves the current entry one place (dir 1 down, -1 up), without wrapping, or null.
 * Returns { run: [name, args], rest?: [name, args][] }: run first, then each of `rest`.
 * A space moves with its whole worktree group (led by its main space), never splitting
 * it, so the shipped ordered() grouping has nothing to undo. An agent moves its tab past
 * the nearest tab with a shown agent in its space.
 */
export function moveAction(tree, current, dir) {
  if (!current) return null;
  if (current.kind === "agent") {
    const space = tree.find((s) => s.id === current.space);
    if (!space || !space.expanded) return null;
    const me = space.agents.find((a) => a.address === current.address);
    if (!me) return null;
    let target = null;
    for (const a of space.agents) {
      if (a.tab === me.tab) continue;
      if (dir > 0 && a.tabIndex > me.tabIndex && (!target || a.tabIndex < target.tabIndex)) target = a;
      if (dir < 0 && a.tabIndex < me.tabIndex && (!target || a.tabIndex > target.tabIndex)) target = a;
    }
    return target ? { run: ["tab.move", { id: me.tab, index: target.tabIndex }] } : null;
  }
  const block = blockOf(tree, current.id);
  if (!block) return null;
  const mine = tree.slice(block.start, block.end);
  const machine = mine[0].machine;
  let other;
  if (dir > 0) {
    if (block.end >= tree.length) return null;
    other = blockOf(tree, tree[block.end].id);
  } else {
    if (block.start === 0) return null;
    other = blockOf(tree, tree[block.start - 1].id);
  }
  const neighbours = tree.slice(other.start, other.end);
  // space.move stays inside a machine's block of spaces.
  if (neighbours[0].machine !== machine) return null;
  const first = dir > 0 ? neighbours[neighbours.length - 1].position - (mine.length - 1) : neighbours[0].position;
  const moves = mine.map((s, i) => ["space.move", { id: s.id, index: first + i }]);
  return { run: moves[0], ...(moves.length > 1 ? { rest: moves.slice(1) } : {}) };
}
