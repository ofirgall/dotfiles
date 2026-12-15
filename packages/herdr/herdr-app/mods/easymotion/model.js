// Pure model for the easymotion mod: label assignment, target ordering,
// typed-prefix matching and jump commands. No UI, no herdr imports.

/** leap.nvim's default label order (KoalaVim keeps it): most comfortable keys first. */
export const ALPHABET = "sfnjklhodweimbuyvrgtaqpcxz";

/**
 * Assign labels to keys ordered by priority. Up to 26 keys: single letters in ALPHABET order.
 * More: every key gets two letters from only the best ceil(sqrt(n)) letters of ALPHABET, for both
 * keys, so the labels spread over the home row instead of piling on one prefix. Pairs go out by
 * comfort (the sum of both letters' ranks; ties: the better first letter): ss, sf, fs, sn, ff,
 * ns, … Uniform length keeps labels prefix-free. Keys beyond 26*26 stay unlabelled.
 * @param {string[]} keys
 * @returns {Record<string, string>}
 */
export function assignLabels(keys) {
  const out = {};
  const a = ALPHABET;
  if (keys.length <= a.length) {
    keys.forEach((k, i) => { out[k] = a[i]; });
    return out;
  }
  const k = Math.min(a.length, Math.ceil(Math.sqrt(keys.length)));
  const pairs = [];
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) pairs.push({ label: a[i] + a[j], cost: i + j, i });
  pairs.sort((x, y) => x.cost - y.cost || x.i - y.i);
  keys.forEach((key, n) => { if (n < pairs.length) out[key] = pairs[n].label; });
  return out;
}

/**
 * Order targets by closeness to the focus, as leap gives the nearest matches the first labels:
 * the panes of the shown tab by distance from the focused pane, then the sidebar by distance from
 * the current row (the focused agent's row, else the current space's), then the tab bar by
 * distance from the current tab. The focused pane, row and tab come last in their group. An agent
 * listed in the sidebar and the tab bar keeps one entry, its sidebar one.
 * @param {{ sidebar?: string[]|null, tabs?: string[]|null,
 *   panes?: { key: string, cx: number, cy: number }[]|null,
 *   focus?: { space?: string|null, tab?: string|null, pane?: string|null, terminal?: string|null }|null }} t
 * @returns {string[]}
 */
export function rankTargets({ sidebar, tabs, panes, focus }) {
  const f = focus || {};
  const byIndex = (list, current) => {
    const at = list.indexOf(current);
    if (at < 0) return list.slice();
    return list
      .map((key, i) => ({ key, d: i === at ? Infinity : Math.abs(i - at), i }))
      .sort((x, y) => x.d - y.d || x.i - y.i)
      .map((e) => e.key);
  };
  const ps = panes || [];
  const here = ps.find((p) => p.key === `pane:${f.pane}`);
  const paneKeys = here
    ? ps
        .map((p, i) => ({ key: p.key, d: p === here ? Infinity : Math.hypot(p.cx - here.cx, p.cy - here.cy), i }))
        .sort((x, y) => x.d - y.d || x.i - y.i)
        .map((e) => e.key)
    : ps.map((p) => p.key);
  const side = sidebar || [];
  const anchor = f.terminal && side.includes(`agent:${f.terminal}`) ? `agent:${f.terminal}` : `space:${f.space}`;
  const seen = new Set();
  const out = [];
  for (const list of [paneKeys, byIndex(side, anchor), byIndex(tabs || [], `tab:${f.tab}`)]) {
    for (const key of list) if (!seen.has(key)) { seen.add(key); out.push(key); }
  }
  return out;
}

/**
 * Order targets: sidebar, then tab bar, then panes, each deduped by key.
 * @param {{ sidebar?: string[]|null, tabs?: string[]|null, panes?: string[]|null }} t
 * @returns {string[]}
 */
export function orderTargets({ sidebar, tabs, panes }) {
  const seen = new Set();
  const out = [];
  for (const list of [sidebar, tabs, panes]) {
    for (const k of list || []) {
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

/**
 * Narrow labels by the typed prefix.
 * @param {Record<string, string>} labels
 * @param {string} typed
 * @returns {{ matching: string[], done: string|null, dead: boolean }}
 */
export function match(labels, typed) {
  const matching = Object.keys(labels).filter((k) => labels[k].startsWith(typed));
  const exact = typed ? matching.find((k) => labels[k] === typed) : undefined;
  return {
    matching,
    done: exact === undefined ? null : exact,
    dead: typed.length > 0 && matching.length === 0,
  };
}

/**
 * Split a label into the typed (muted) part and the rest (bright).
 * @param {string} label
 * @param {string} typed
 * @returns {{ typed: string, rest: string }}
 */
export function split(label, typed) {
  if (typed && label.startsWith(typed)) {
    return { typed, rest: label.slice(typed.length) };
  }
  return { typed: "", rest: label };
}

/**
 * Map a `kind:id` key to a herdr command. Splits on the first colon only.
 * @param {string} key
 * @returns {[string, object]|null}
 */
export function jumpCommand(key) {
  const i = key.indexOf(":");
  if (i < 0) return null;
  const kind = key.slice(0, i);
  const id = key.slice(i + 1);
  switch (kind) {
    case "space": return ["space.select", { id }];
    case "tab": return ["tab.select", { id }];
    case "pane": return ["pane.focus", { pane: id }];
    case "agent": return ["agent.focus", { terminal: id }];
    default: return null;
  }
}

/**
 * Pane ids top-left to bottom-right: by y (4px tolerance), then x.
 * @param {{ pane: string, x: number, y: number, w: number, h: number }[]} rects
 * @returns {string[]}
 */
export function paneOrder(rects) {
  const TOL = 4;
  return [...rects]
    .sort((a, b) => (Math.abs(a.y - b.y) > TOL ? a.y - b.y : a.x - b.x))
    .map((r) => r.pane);
}

/**
 * Key reducer for the overlay.
 * @param {string} typed
 * @param {string} key
 * @returns {{ typed: string, action: "type"|"back"|"cancel"|"ignore" }}
 */
export function nextTyped(typed, key) {
  if (key === "backspace") return { typed: typed.slice(0, -1), action: "back" };
  if (key === "escape") return { typed, action: "cancel" };
  if (typeof key === "string" && /^[a-zA-Z]$/.test(key)) {
    return { typed: typed + key.toLowerCase(), action: "type" };
  }
  return { typed, action: "ignore" };
}

// --- Pane geometry -------------------------------------------------------------------------------
// herdr-app reports no rects, so they are worked out from the declared layout (see design decision 9):
// px sizes and gaps scale with the zoom, weights share what is left, dividers stay 1 unzoomed px.
// All rects are in window px (what viewport_size() and an overlay's `at` use).

const num = (v) => (typeof v === "number" && isFinite(v) ? v : 0);

function padOf(node, z) {
  const p = node.padding;
  if (typeof p === "number") return { v: p * z, h: p * z };
  if (Array.isArray(p)) return { v: num(p[0]) * z, h: num(p[1] ?? p[0]) * z };
  return { v: 0, h: 0 };
}

/**
 * Split `total` along an axis among visible children: px children first, weight children share the rest.
 * @returns {number[]} one size per child (0 for hidden ones)
 */
function share(children, total, z, between) {
  const vis = children.filter((c) => !c.hidden);
  const gaps = Math.max(0, vis.length - 1) * between;
  let fixed = 0;
  let weights = 0;
  for (const c of vis) {
    if (typeof c.size?.px === "number") fixed += c.size.px * z;
    else weights += typeof c.size?.weight === "number" ? c.size.weight : 1;
  }
  const left = Math.max(0, total - gaps - fixed);
  return children.map((c) => {
    if (c.hidden) return 0;
    if (typeof c.size?.px === "number") return c.size.px * z;
    const w = typeof c.size?.weight === "number" ? c.size.weight : 1;
    return weights > 0 ? (left * w) / weights : 0;
  });
}

/**
 * The rect of the block showing the active tab, plus the pane gap it asks for.
 * @param {any} node layout() tree
 * @param {{ width: number, height: number }} viewport window px
 * @param {number} zoom
 * @returns {{ x: number, y: number, w: number, h: number, gap: number } | null}
 */
export function tabArea(node, viewport, zoom = 1) {
  const z = zoom || 1;
  const walk = (n, r) => {
    if (!n || n.hidden) return null;
    if (n.content && n.content.tab === "active") {
      return { ...r, gap: num(n.content.pane?.gap) };
    }
    const kids = Array.isArray(n.children) ? n.children : null;
    if (!kids || (n.type !== "row" && n.type !== "column")) {
      return kids ? walkStack(n, kids, r) : null;
    }
    const pad = padOf(n, z);
    const inner = { x: r.x + pad.h, y: r.y + pad.v, w: Math.max(0, r.w - 2 * pad.h), h: Math.max(0, r.h - 2 * pad.v) };
    const row = n.type === "row";
    const gap = num(n.gap) * z;
    const div = n.divider ? num(n.divider.width) : 0; // dividers stay unzoomed
    const between = gap + div;
    const sizes = share(kids, row ? inner.w : inner.h, z, between);
    let pos = row ? inner.x : inner.y;
    for (let i = 0; i < kids.length; i++) {
      if (kids[i].hidden) continue;
      const cr = row ? { x: pos, y: inner.y, w: sizes[i], h: inner.h } : { x: inner.x, y: pos, w: inner.w, h: sizes[i] };
      const hit = walk(kids[i], cr);
      if (hit) return hit;
      pos += sizes[i] + between;
    }
    return null;
  };
  // A stack shows one child at the full rect: try all of them.
  const walkStack = (n, kids, r) => {
    for (const k of kids) {
      const hit = walk(k, r);
      if (hit) return hit;
    }
    return null;
  };
  return walk(node, { x: 0, y: 0, w: num(viewport?.width), h: num(viewport?.height) });
}

export function findNode(n, id) {
  if (!n) return null;
  if (n.id === id) return n;
  for (const c of n.children || []) {
    const hit = findNode(c, id);
    if (hit) return hit;
  }
  return null;
}

/**
 * Pane rects of the shown tab, window px. Minimized panes are left out (their siblings share the room);
 * with `tabLayout.zoomed` set only the zoomed pane, or the panes of the zoomed split, fill the area.
 * @param {{ layout: any, viewport: {width:number,height:number}, zoom?: number, tabLayout: any, panes?: any[] }} a
 * @returns {{ area: {x:number,y:number,w:number,h:number}, rects: { pane: string, x: number, y: number, w: number, h: number }[] } | null}
 */
export function paneRects({ layout, viewport, zoom = 1, tabLayout, panes = [] }) {
  const z = zoom || 1;
  const area = tabArea(layout, viewport, z);
  if (!area || !tabLayout || !tabLayout.root) return null;
  const gap = area.gap * z;
  const minimized = new Set(panes.filter((p) => p.minimized).map((p) => p.pane));
  const rects = [];
  const place = (n, r) => {
    if (n.kind === "pane") {
      if (!minimized.has(n.id)) rects.push({ pane: n.id, x: r.x, y: r.y, w: r.w, h: r.h });
      return;
    }
    const kids = (n.children || []).filter((c) => !hollow(c));
    if (n.kind === "stack") {
      const shown = kids.find((c) => c.id === n.active) || kids[0];
      if (shown) place(shown, r);
      return;
    }
    const row = n.kind === "row";
    const total = kids.reduce((s, c) => s + (num(c.weight) || 1), 0);
    const left = Math.max(0, (row ? r.w : r.h) - Math.max(0, kids.length - 1) * gap);
    let pos = row ? r.x : r.y;
    for (const c of kids) {
      const size = (left * (num(c.weight) || 1)) / total;
      place(c, row ? { x: pos, y: r.y, w: size, h: r.h } : { x: r.x, y: pos, w: r.w, h: size });
      pos += size + gap;
    }
  };
  // A node with no visible pane in it takes no room.
  const hollow = (n) => {
    if (n.kind === "pane") return minimized.has(n.id);
    return (n.children || []).every(hollow);
  };
  const full = { x: area.x, y: area.y, w: area.w, h: area.h };
  let root = tabLayout.root;
  if (tabLayout.zoomed) {
    const zn = findNode(tabLayout.root, tabLayout.zoomed);
    if (zn) root = zn;
  }
  if (!hollow(root)) place(root, full);
  return { area: full, rects };
}
