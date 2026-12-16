// Pure helpers for the cards style (render/cards.js). No imports from the app.

/** `#rrggbb` with an alpha (0..1) as `#rrggbbaa`; anything else is returned unchanged. */
export function alpha(color, a) {
  const m = typeof color === "string" ? /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(color.trim()) : null;
  if (!m) return color;
  const v = Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, "0");
  return `#${m[1]}${v}`;
}

// Spinner and status marks programs put in front of their terminal title.
const TITLE_MARKS = /^[\s⠀-⣿✳✻✽✶✢·*•◐◓◑◒⠂⠐]+/u;

/** The first letter (or leading emoji) of a name, for a space tile. */
export function initial(name) {
  const s = String(name ?? "").trim();
  const emoji = /^\p{Extended_Pictographic}️?/u.exec(s);
  if (emoji) return emoji[0];
  return ([...s][0] ?? "?").toUpperCase();
}

/**
 * What an agent row says: `name` (pane name, else a named tab, else the program) and `detail`
 * (the terminal title the program set, when it says something the name doesn't: not when it
 * starts with the name).
 * a: the tree's AgentNode; program: the app's Program for its terminal (may be null).
 */
export function agentText(a, program) {
  const programName = program?.name || a.app || "agent";
  const tab = typeof a.tabName === "string" && a.tabName.trim() && !/^\d+$/.test(a.tabName.trim()) ? a.tabName.trim() : null;
  const name = a.paneName || tab || programName;
  const title = String(a.title ?? "").replace(TITLE_MARKS, "").trim();
  const same = (x) => x && title.toLowerCase() === String(x).toLowerCase();
  // A tab named after the title is often a cut-down copy of it (auto-rename's length limit).
  const lead = String(name).replace(/…$/, "").trim().toLowerCase();
  const echoes = lead !== "" && title.toLowerCase().startsWith(lead);
  const detail = title && !echoes && !same(programName) && !same(a.app) && !same(a.address) ? title : null;
  return { name, detail, programName };
}

/** Coarse age for an agent's status: 45s, 3m, 2h, 4d; null when unknown. */
export function age(sinceMs, nowMs) {
  if (typeof sinceMs !== "number" || !Number.isFinite(sinceMs)) return null;
  const s = Math.max(0, Math.floor((nowMs - sinceMs) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/**
 * Groups the tree's flat list (worktree spaces follow their main space at depth 1) into
 * [{ main, worktrees }] in display order.
 */
export function cardGroups(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.depth > 0 && out.length) out[out.length - 1].worktrees.push(n);
    else out.push({ main: n, worktrees: [] });
  }
  return out;
}

/**
 * The worktrees of a card group as a tree by depth: [{ node, children }], each node under the
 * nearest earlier node one level up (depth 1 sits under the group's main space).
 */
export function nestCards(worktrees) {
  const top = [];
  const stack = []; // the open branch: stack[d - 1] holds the last node at depth d
  for (const n of worktrees) {
    const d = Math.max(1, Math.min(n.depth, stack.length + 1));
    const entry = { node: n, children: [] };
    if (d === 1) top.push(entry); else stack[d - 2].children.push(entry);
    stack.length = d - 1;
    stack.push(entry);
  }
  return top;
}

/**
 * The tree with its minimized spaces folded away. nodes: the flat tree (each node's nesting right
 * after it, by depth); minimized: space ids; open: keys of folds shown open. A minimized space
 * goes with everything under it, the active one too. Each sibling list that
 * lost spaces ends with `{ id: "more:<key>", depth, more: { key, count, agents, open } }`, key the
 * parent's id (top level: `top:<machine>`, then `scope`: a group's run of spaces adds its own); in an open fold the spaces stay, with `minimized: true`.
 */
export function foldMinimized(nodes, minimized, open = new Set(), scope = "") {
  if (!minimized?.size) return nodes;
  const roots = [];
  const stack = [];
  for (const n of nodes) {
    while (stack.length && stack[stack.length - 1].node.depth >= n.depth) stack.pop();
    const e = { node: n, kids: [] };
    (stack.length ? stack[stack.length - 1].kids : roots).push(e);
    stack.push(e);
  }
  const flat = (e) => [e.node, ...e.kids.flatMap(flat)];
  // `inside`: the list hangs under a minimized space, shown because its fold is open; that fold
  // already counts and lists everything under it, so minimized spaces here get no fold of their
  // own (no second "show fewer") and show with it.
  const emit = (list, key, inside = false) => {
    if (inside) return list.flatMap((e) => [minimized.has(e.node.id) ? { ...e.node, minimized: true } : e.node, ...emit(e.kids, e.node.id, true)]);
    const shown = open.has(key);
    const hidden = [];
    const out = [];
    for (const e of list) {
      const mini = minimized.has(e.node.id);
      if (mini) hidden.push(e);
      if (mini && !shown) continue;
      out.push(mini ? { ...e.node, minimized: true } : e.node, ...emit(e.kids, e.node.id, mini));
    }
    if (hidden.length) {
      out.push({
        id: `more:${key}`, depth: list[0].node.depth, machine: list[0].node.machine,
        more: {
          key, count: hidden.length, agents: hidden.flatMap(flat).flatMap((n) => n.agents ?? []), open: shown,
          // What the hover card lists: each hidden space and its nesting, indented from the list's depth.
          spaces: hidden.flatMap(flat).map((n) => ({ ...n, minimized: true, depth: n.depth - list[0].node.depth })),
        },
      });
    }
    return out;
  };
  return emit(roots, `top:${nodes[0]?.machine ?? ""}${scope}`);
}

/**
 * The group-level twin of foldMinimized. nodes: the flat tree with group headers (groups.js
 * withGroupHeaders). A header with `group.minimized` goes, with the spaces after it; each machine
 * that lost groups ends its section with
 * `{ id: "more:groups:<machine>", depth: 0, machine, moreGroups: { key, count, groups } }`, groups
 * being the hidden `{ id, name, counts, agents }` in order. Nothing minimized: the nodes as they were.
 */
export function foldMinimizedGroups(nodes) {
  if (!nodes.some((n) => n.group?.minimized)) return nodes;
  const out = [];
  let hidden = [];
  let machine;
  let into = null; // the hidden group whose spaces we are passing
  const flush = () => {
    if (!hidden.length) return;
    const key = `groups:${machine ?? ""}`;
    out.push({ id: `more:${key}`, depth: 0, machine, moreGroups: { key, count: hidden.length, groups: hidden } });
    hidden = [];
  };
  nodes.forEach((n, i) => {
    if (i > 0 && (n.machine ?? null) !== machine) flush();
    machine = n.machine ?? null;
    if (n.group) {
      into = n.group.minimized ? { id: n.group.id, name: n.group.name, counts: n.group.counts, agents: [] } : null;
      if (into) hidden.push(into); else out.push(n);
    } else if (into) into.agents.push(...(n.agents ?? []));
    else out.push(n);
  });
  flush();
  return out;
}

/** Ids of the spaces a minimize hides: the minimized ones and everything nested under them. */
export function minimizedIds(nodes, minimized) {
  const out = new Set();
  if (!minimized?.size) return out;
  let under = null; // depth of the minimized space whose nesting we are in
  for (const n of nodes) {
    if (under !== null && n.depth <= under) under = null;
    if (under === null && minimized.has(n.id)) under = n.depth;
    if (under !== null) out.add(n.id);
  }
  return out;
}

/** Status counts of a space's agents, most urgent first: [{status, count}]. */
export function statusSummary(agents) {
  const order = ["blocked", "working", "done", "idle"];
  const counts = new Map();
  for (const a of agents) counts.set(a.status, (counts.get(a.status) ?? 0) + 1);
  return order.filter((s) => counts.has(s)).map((status) => ({ status, count: counts.get(status) }));
}

/** An agent terminal's codediff review progress, from the `codediff.left` / `codediff.total`
 *  labels the editor sets: `{ left, total }`, or null without a review open. */
export function reviewProgress(labels) {
  const left = Number.parseInt(labels?.["codediff.left"], 10);
  const total = Number.parseInt(labels?.["codediff.total"], 10);
  if (!Number.isFinite(left) || !Number.isFinite(total) || left < 0 || total <= 0) return null;
  return { left: Math.min(left, total), total };
}

/** Open codediff reviews per space: `Map<spaceId, Review[]>`, one per terminal with codediff
 *  labels (any program: a plain nvim counts), in pane order. Review: `{ terminal, pane, name,
 *  tabIndex, left, total, focused }`; `name` is the pane's name, else its named tab's, else
 *  "Review". paneList: app panes; spaceList: app spaces with their tabs; labelsOf: address ->
 *  labels; focusedTerminal: the focused terminal's address, or null. */
export function reviewsBySpace(paneList, spaceList, labelsOf, focusedTerminal = null) {
  const tabs = new Map();
  for (const s of spaceList ?? []) for (const t of s.tabs ?? []) tabs.set(t.id, { space: s.id, tab: t });
  const out = new Map();
  for (const p of paneList ?? []) {
    const r = p.terminal ? reviewProgress(labelsOf.get(p.terminal)) : null;
    const at = tabs.get(p.tab);
    if (!r || !at) continue;
    const name = p.name || (at.tab.named ? at.tab.name : null) || "Review";
    if (!out.has(at.space)) out.set(at.space, []);
    out.get(at.space).push({ terminal: p.terminal, pane: p.pane, name, tabIndex: at.tab.index ?? 0, ...r, focused: p.terminal === focusedTerminal });
  }
  return out;
}

/**
 * A space's agent rows with tab `tab`'s rows moved before (or `after`) tab `target`'s rows: the
 * order a drag within the space previews. Unchanged when either tab has no rows. Pure.
 */
export function reorderAgents(agents, tab, target, after) {
  const mine = agents.filter((a) => a.tab === tab), rest = agents.filter((a) => a.tab !== tab);
  const at = rest.map((a) => a.tab === target);
  if (!mine.length || !at.includes(true)) return agents;
  const i = after ? at.lastIndexOf(true) + 1 : at.indexOf(true);
  return [...rest.slice(0, i), ...mine, ...rest.slice(i)];
}

/** The tab index (tab.move's `index`) that puts a tab at index `from` before (or `after`) the
 *  tab at index `to`; null when it is already there. Pure. */
export function reorderIndex(from, to, after) {
  const index = from < to ? (after ? to : to - 1) : (after ? to + 1 : to);
  return index === from ? null : index;
}
