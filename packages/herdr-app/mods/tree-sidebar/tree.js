// The space -> agent tree, flattened to rows. Pure: no imports, no globals.
// Ported from the fork's sidebar (workspace_entries, SpaceAgentIndex, space_gap_after,
// render_children) and the shipped spaces mod's ordered() worktree grouping.

export const DEFAULT_TREE_GLYPHS = { branch: "├─", last: "└─", rail: "│" };
export const DEFAULT_ROW_CFG = {
  row_gap: 0,
  subspace_row_gap: 0,
  row_gap_after_agents_only: false,
  group_gap: null,
  tree_worktrees: DEFAULT_TREE_GLYPHS,
  tree_agents: DEFAULT_TREE_GLYPHS,
  connector_width: 2,
  highlight_from: "row",
};

export const spaceKey = (id) => `space:${id}`;
export const agentKey = (address) => `agent:${address}`;

// blocked > working > done > idle (the spec's order, not the app's tab.status order).
const URGENCY = ["blocked", "working", "done", "idle"];
const mostUrgent = (statuses) => {
  let best = -1;
  for (const s of statuses) {
    const i = URGENCY.indexOf(s);
    if (i !== -1 && (best === -1 || i < best)) best = i;
  }
  return best === -1 ? null : URGENCY[best];
};

const lookup = (m, k) => (m instanceof Map ? m.get(k) : m ? m[k] : undefined);

/**
 * buildTree({ spaces, agents, terminals, git, expandedOverrides, mode, compact }) -> SpaceNode[]
 *
 * Returns the spaces in display order (a flat list; worktree children are depth 1 and
 * follow their main space). `git` maps space id -> { repo, linked, name, branch, ahead,
 * behind } | null (object or Map; the caller resolves the shipped mod's where() key).
 * `expandedOverrides` maps space id -> boolean. `mode`: off | collapsed | expanded.
 * `reviews` maps space id -> codediff reviews (cards-model reviewsBySpace): one open in a
 * terminal that is no agent becomes a row among the agents (`review: true`), numbered with them.
 */
export function buildTree({
  spaces = [],
  agents = [],
  terminals = [],
  git = {},
  expandedOverrides = {},
  mode = "expanded",
  compact = true,
  reviews = new Map(),
} = {}) {
  const addresses = new Set(agents.map((a) => a.address));
  // A kept hc sub-agent has a terminal whose parent is another agent: no row of its own,
  // unless pinned (as the shipped agents mod does).
  const nested = new Set();
  const labelsOf = new Map();
  for (const t of terminals) {
    if (!t || !t.address) continue;
    labelsOf.set(t.address, t.labels || {});
    if (t.parent && t.parent !== t.address && addresses.has(t.parent)) nested.add(t.address);
  }

  const bySpace = new Map();
  agents.forEach((a, order) => {
    if (a.pinned !== true && nested.has(a.address)) return;
    if (!bySpace.has(a.space)) bySpace.set(a.space, []);
    bySpace.get(a.space).push({ a, order });
  });

  const nodes = spaces.map((s, i) => {
    const list = (bySpace.get(s.id) || []).slice().sort((x, y) => (x.a.tab_index - y.a.tab_index) || (x.order - y.order));
    const labels = (a) => ({ ...(labelsOf.get(a.address) || {}) });
    const agentNodes = mode === "off" ? [] : list.map(({ a }) => {
      const l = labels(a);
      return {
        kind: "agent",
        address: a.address,
        pane: a.pane,
        space: a.space,
        tab: a.tab,
        tabIndex: a.tab_index,
        tabName: a.tab_name,
        status: a.status,
        app: a.app ?? null,
        title: a.title ?? "",
        paneName: a.pane_name ?? null,
        focused: Boolean(a.focused),
        since: a.since ?? null,
        transcript: l["claude.transcript"] || null,
        labels: l,
      };
    });
    if (mode !== "off") {
      const shown = new Set(agentNodes.map((a) => a.address));
      for (const r of lookup(reviews, s.id) || []) {
        if (shown.has(r.terminal)) continue;
        agentNodes.push({
          kind: "agent", review: true, address: r.terminal, pane: r.pane, space: s.id, tab: null,
          tabIndex: r.tabIndex, tabName: null, status: null, app: null, title: "", paneName: r.name,
          focused: r.focused, since: null, transcript: null, labels: { ...(labelsOf.get(r.terminal) || {}) },
        });
      }
      agentNodes.sort((x, y) => x.tabIndex - y.tabIndex);
    }
    const override = lookup(expandedOverrides, s.id);
    const expanded = mode === "off" ? false : typeof override === "boolean" ? override : mode === "expanded";
    return {
      kind: "space",
      id: s.id,
      name: s.name,
      folder: s.folder ?? "",
      machine: s.machine ?? null,
      branch: s.branch ?? null,
      status: mostUrgent(list.map(({ a }) => a.status)),
      active: Boolean(s.active),
      position: i + 1,
      git: lookup(git, s.id) ?? null,
      depth: 0,
      lastInGroup: true,
      expanded,
      agents: agentNodes,
    };
  });

  if (!compact) return nodes;

  // Worktrees go under the first main space of their repository, in space order.
  const mains = new Set(nodes.filter((n) => n.git && !n.git.linked).map((n) => n.git.repo));
  const isNested = (n) => Boolean(n.git && n.git.linked && mains.has(n.git.repo));
  const out = [];
  const placed = new Set();
  for (const n of nodes) {
    if (isNested(n)) continue;
    out.push(n);
    if (!n.git || n.git.linked || placed.has(n.git.repo)) continue;
    placed.add(n.git.repo);
    const kids = nodes.filter((k) => isNested(k) && k.git.repo === n.git.repo);
    kids.forEach((k, i) => {
      k.depth = 1;
      k.lastInGroup = i === kids.length - 1;
      out.push(k);
    });
    if (kids.length) n.lastInGroup = false;
  }
  return out;
}

const fit = (glyph, width) => {
  const cps = [...String(glyph ?? "")];
  while (cps.length < width) cps.push(" ");
  return cps.slice(0, width).join("");
};

const resolveCfg = (cfg = {}) => {
  const num = (v, d) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : d);
  const glyphs = (g, d) => ({
    branch: g && typeof g.branch === "string" && g.branch ? g.branch : d.branch,
    last: g && typeof g.last === "string" && g.last ? g.last : d.last,
    rail: g && typeof g.rail === "string" && g.rail ? g.rail : d.rail,
  });
  const from = ["row", "connector", "after_connector"].includes(cfg.highlight_from) ? cfg.highlight_from : "row";
  return {
    row_gap: num(cfg.row_gap, 0),
    subspace_row_gap: num(cfg.subspace_row_gap, 0),
    row_gap_after_agents_only: cfg.row_gap_after_agents_only === true,
    group_gap: Number.isFinite(cfg.group_gap) && cfg.group_gap >= 0 ? Math.floor(cfg.group_gap) : null,
    worktrees: glyphs(cfg.tree_worktrees, DEFAULT_TREE_GLYPHS),
    agents: glyphs(cfg.tree_agents, DEFAULT_TREE_GLYPHS),
    width: Math.max(1, num(cfg.connector_width, 2)),
    from,
  };
};

/**
 * flattenRows(tree, cfg) -> Row[]
 * Row = { key, kind: "space"|"agent"|"gap", depth, connector: { glyph, rails, railGlyph, blank, prefix },
 *         focused, highlightFrom, highlightCol, node }
 * `connector.prefix` is the whole text drawn before the row (rails then glyph, each `connector_width` wide).
 * `highlightCol` is the column the focus highlight starts at.
 */
export function flattenRows(tree, cfg = {}) {
  const c = resolveCfg(cfg);
  const blank = " ".repeat(c.width);
  const rows = [];
  const make = (key, kind, depth, glyph, rails, railGlyph, focused, node) => {
    const g = glyph == null ? null : fit(glyph, c.width);
    const prefix = rails.map((r) => (r ? railGlyph : blank)).join("") + (g ?? "");
    const connectorCol = rails.length * c.width;
    const col = c.from === "row" ? 0 : c.from === "connector" ? connectorCol : connectorCol + (g == null ? 0 : c.width);
    return {
      key, kind, depth,
      connector: { glyph: g, rails, railGlyph, blank, prefix },
      focused, highlightFrom: c.from, highlightCol: col, node,
    };
  };
  tree.forEach((s, i) => {
    const next = tree[i + 1] ?? null;
    const shown = s.expanded && s.agents.length > 0;
    const followers = next ? next.depth === 1 : false; // worktrees follow this space's agents
    const agentFocused = shown && s.agents.some((a) => a.focused);
    const wtRail = fit(c.worktrees.rail, c.width);
    rows.push(make(
      spaceKey(s.id), "space", s.depth,
      s.depth === 1 ? (s.lastInGroup ? c.worktrees.last : c.worktrees.branch) : null,
      [], wtRail, s.active && !agentFocused, s,
    ));
    if (shown) {
      const railGlyph = fit(c.agents.rail, c.width);
      s.agents.forEach((a, k) => {
        const lastAgent = k === s.agents.length - 1;
        // A main space's last agent stays a branch while worktrees follow, as the fork does.
        const glyph = lastAgent && !(s.depth === 0 && followers) ? c.agents.last : c.agents.branch;
        const rails = s.depth === 1 ? [!s.lastInGroup] : [];
        const row = make(agentKey(a.address), "agent", s.depth + 1, glyph, rails, wtRail, a.focused, a);
        // What subagent rows under this agent draw: the agents' rail, then a blank when this is the last agent.
        row.connector.agentRail = railGlyph;
        row.connector.lastAgent = lastAgent && !(s.depth === 0 && followers);
        rows.push(row);
      });
    }
    if (next) {
      const closes = s.depth === 1 && next.depth === 0;
      let gap = 0;
      if (!(c.row_gap_after_agents_only && !shown && !closes)) {
        gap = next.depth === 1 ? c.subspace_row_gap : closes && c.group_gap != null ? c.group_gap : c.row_gap;
      }
      for (let n = 0; n < gap; n++) rows.push(make(`gap:${s.id}:${n}`, "gap", 0, null, [], wtRail, false, null));
    }
  });
  return rows;
}
