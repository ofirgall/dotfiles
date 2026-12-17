// Space meta: the `herdr.space-meta` document's pure readers and writers (nesting, worktree
// folders, per-space flags, links, sidebar groups). Every `with*` writer returns a new value, keeps
// fields it does not know, and is meant for `doc.update`. Pure: callers supply the data and write.

import { statusSummary } from "./status.js";
import { isWebUrl } from "./links.js";

/** The `herdr.space-meta` entries: space id -> { parent?, folder?, ... }. */
export function metaSpaces(meta) {
  const s = meta && typeof meta === "object" ? meta.spaces : null;
  return s && typeof s === "object" && !Array.isArray(s) ? s : {};
}

/**
 * Space id -> the space it hangs under, from the meta doc; false for a space dragged out of its
 * nesting (`root: true`), which stays at the top even when it is a linked worktree of a repo.
 */
export function parentsOf(meta) {
  const out = {};
  for (const [id, v] of Object.entries(metaSpaces(meta))) {
    if (v && v.root === true) out[id] = false;
    else if (v && typeof v.parent === "string" && v.parent) out[id] = v.parent;
  }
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
  const entry = { ...(meta.spaces[id] ?? {}), parent, folder };
  delete entry.root;
  meta.spaces[id] = entry;
  return meta;
}

/**
 * What `doc.update` writes when space `id` is dragged into or out of a nesting: `parent` a space
 * id (it hangs under that space), or false (it stays at the top, even as a linked worktree).
 */
export function withNesting(value, id, parent) {
  const meta = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : { v: 1 };
  meta.v ??= 1;
  meta.spaces = { ...metaSpaces(meta) };
  const entry = { ...(meta.spaces[id] ?? {}) };
  delete entry.root;
  delete entry.parent;
  if (parent === false) entry.root = true;
  else if (typeof parent === "string" && parent) entry.parent = parent;
  if (Object.keys(entry).length) meta.spaces[id] = entry; else delete meta.spaces[id];
  return meta;
}


/** Links of one space from the space-meta value: token -> web URL. */
export function spaceLinks(meta, spaceId) {
  const out = {};
  const links = metaSpaces(meta)[spaceId]?.links;
  if (!links || typeof links !== "object") return out;
  for (const token of Object.keys(links)) {
    if (token && isWebUrl(links[token])) out[token] = links[token];
  }
  return out;
}

const flagSet = (meta, flag) => new Set(Object.entries(metaSpaces(meta)).filter(([, v]) => v && v[flag]).map(([id]) => id));

/** Space ids left out of the jump numbers (`skip`). */
export const skipSet = (meta) => flagSet(meta, "skip");

/** Space ids folded into their list's "+N more" (`minimized`). */
export const minimizedSet = (meta) => flagSet(meta, "minimized");

/**
 * What `doc.update` writes: per-space flag `flag` (skip, minimized) of space `id` on or off; `on`
 * undefined flips it. An entry left empty is dropped; other fields are kept.
 */
export function withSpaceFlag(value, id, flag, on) {
  const meta = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : { v: 1 };
  meta.v ??= 1;
  meta.spaces = { ...metaSpaces(meta) };
  const entry = { ...(meta.spaces[id] ?? {}) };
  if (on ?? !entry[flag]) entry[flag] = true; else delete entry[flag];
  if (Object.keys(entry).length) meta.spaces[id] = entry; else delete meta.spaces[id];
  return meta;
}

// Groups: named, ordered buckets of spaces inside a machine's section, kept as
// `groups: [{ id, name, machine, minimized? }]` (array order = drawn order) and `spaces[id].group`.
// Only a root space stores its group: a nested space reads its root's.

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const mach = (m) => m ?? null;
const base = (value) => {
  const meta = isObj(value) ? { ...value } : { v: 1 };
  meta.v ??= 1;
  return meta;
};
const listOf = (meta) => (Array.isArray(meta?.groups) ? meta.groups : []);

/**
 * The meta doc's groups in drawn order, as { id, name, machine (null: this computer), minimized };
 * malformed entries and repeated ids are dropped. With `machine` given (null: this computer),
 * only that machine's.
 */
export function groupsOf(meta, machine) {
  const seen = new Set();
  const out = [];
  for (const g of listOf(meta)) {
    if (!isObj(g) || typeof g.id !== "string" || !g.id || seen.has(g.id) || typeof g.name !== "string") continue;
    seen.add(g.id);
    out.push({ id: g.id, name: g.name, machine: mach(g.machine), minimized: g.minimized === true });
  }
  return machine === undefined ? out : out.filter((g) => g.machine === mach(machine));
}

/** The top of `spaceId`'s nesting chain in `tree` (the flat nodes { id, parent }): itself when not nested. */
export function rootOf(tree, spaceId) {
  const parent = new Map((tree ?? []).map((n) => [n.id, n.parent ?? null]));
  const seen = new Set([spaceId]);
  let root = spaceId;
  for (let p = parent.get(root); p && parent.has(p) && !seen.has(p); p = parent.get(root)) { seen.add(p); root = p; }
  return root;
}

/** The ids of `spaceId`'s whole family: its root and every space nested under it, root first. */
export function familyOf(tree, spaceId) {
  const root = rootOf(tree, spaceId);
  return [root, ...(tree ?? []).map((n) => n.id).filter((id) => id !== root && rootOf(tree, id) === root)];
}

/** A fresh group id: "g-" and a few base36 characters. */
export const newGroupId = (rand = Math.random) => `g-${Math.floor(rand() * 36 ** 6).toString(36).padStart(6, "0")}`;

/**
 * The id of the group a space is in, resolved through its root: `tree` is the flat nodes ({ id, parent })
 * and a nested space reads the group of the top of its chain, whatever its own entry says. An
 * id the doc has no group for (deleted in another window) is null: Ungrouped.
 */
export function groupOf(meta, tree, spaceId) {
  const gid = metaSpaces(meta)[rootOf(tree, spaceId)]?.group;
  return typeof gid === "string" && groupsOf(meta).some((g) => g.id === gid) ? gid : null;
}

/** What `doc.update` writes: `spaceIds` (a family's root and worktrees) in group `groupId`, null: Ungrouped. */
export function withGroup(value, spaceIds, groupId) {
  const meta = base(value);
  meta.spaces = { ...metaSpaces(meta) };
  for (const id of spaceIds) {
    const entry = { ...(meta.spaces[id] ?? {}) };
    if (typeof groupId === "string" && groupId) entry.group = groupId; else delete entry.group;
    if (Object.keys(entry).length) meta.spaces[id] = entry; else delete meta.spaces[id];
  }
  return meta;
}

/** A family into a group: its root (family[0]) stores `groupId`, the nested spaces lose any of their own (D1). */
export function withFamilyGroup(value, family, groupId) {
  return withGroup(withGroup(value, family.slice(1), null), family.slice(0, 1), groupId);
}

/** Appends a group { id, name, machine } (the value unchanged for an empty name or a known id). */
export function withNewGroup(value, { id, name, machine = null }) {
  const clean = String(name ?? "").trim();
  if (!clean || !id || listOf(value).some((g) => g?.id === id)) return value;
  const meta = base(value);
  meta.groups = [...listOf(meta), { id, name: clean, machine: mach(machine), minimized: false }];
  return meta;
}

/** Renames group `id` (the value unchanged for an empty name or an unknown id). */
export function withRenamedGroup(value, id, name) {
  const clean = String(name ?? "").trim();
  if (!clean || !listOf(value).some((g) => g?.id === id)) return value;
  const meta = base(value);
  meta.groups = listOf(meta).map((g) => (g?.id === id ? { ...g, name: clean } : g));
  return meta;
}

/** Deletes group `id` and clears it from every space, which falls back to Ungrouped. */
export function withoutGroup(value, id) {
  const meta = base(value);
  meta.groups = listOf(meta).filter((g) => g?.id !== id);
  meta.spaces = { ...metaSpaces(meta) };
  for (const [sid, v] of Object.entries(meta.spaces)) {
    if (!isObj(v) || v.group !== id) continue;
    const entry = { ...v };
    delete entry.group;
    if (Object.keys(entry).length) meta.spaces[sid] = entry; else delete meta.spaces[sid];
  }
  return meta;
}

/** Group `id` minimized (on) or restored; the flag is dropped when restored. */
export function withGroupMinimized(value, id, on) {
  const meta = base(value);
  meta.groups = listOf(meta).map((g) => {
    if (g?.id !== id) return g;
    const { minimized, ...rest } = g;
    return on ? { ...rest, minimized: true } : rest;
  });
  return meta;
}

/**
 * orderByGroups(rows, meta, { idOf, machineOf, depthOf }) -> rows
 *
 * rows: nestSpaces' output, top-level families (a depth 0 row and the deeper rows after it).
 * A stable sort of the families by machine (in order of first appearance), then the group's
 * place in the doc, Ungrouped last; a family stays together, in its order, and families of one
 * group keep their relative order. Without groups, the rows as they were.
 */
export function orderByGroups(rows, meta, { idOf = (r) => r.id, machineOf = (r) => r.machine ?? null, depthOf = (r) => r.depth } = {}) {
  const groups = groupsOf(meta);
  if (!groups.length) return rows;
  const place = new Map(groups.map((g, i) => [g.id, i]));
  const spaces = metaSpaces(meta);
  const families = [];
  for (const r of rows) {
    if (depthOf(r) > 0 && families.length) families[families.length - 1].rows.push(r);
    else families.push({ rows: [r], machine: mach(machineOf(r)), root: idOf(r) });
  }
  const machines = [...new Set(families.map((f) => f.machine))];
  const key = (f) => {
    const g = spaces[f.root]?.group;
    const gi = place.get(g);
    // A group of another machine reads as Ungrouped here.
    return [machines.indexOf(f.machine), gi !== undefined && groups[gi].machine === f.machine ? gi : Infinity];
  };
  const keyed = families.map((f, i) => ({ f, i, k: key(f) }));
  keyed.sort((a, b) => (a.k[0] - b.k[0]) || (a.k[1] === b.k[1] ? 0 : a.k[1] < b.k[1] ? -1 : 1) || (a.i - b.i));
  return keyed.flatMap(({ f }) => f.rows);
}

/**
 * withGroupHeaders(tree, meta, { collapsed, peeked }) -> nodes
 *
 * tree: the flat space nodes (depth, parent, machine, agents). In each machine that has groups, a
 * header node precedes each group's spaces (groups in the doc's order, empty ones too), then an
 * Ungrouped header and its spaces:
 *   { id: "group:<gid>", depth: 0, machine, group: { id, name, collapsed, peeked, minimized, counts, ungrouped? } }
 * (Ungrouped: id "group:ungrouped:<machine>", group.id null, ungrouped: true, never collapsed.)
 * counts: [{ status, count }] of the agents in the group's spaces, most urgent first.
 * collapsed: ids of the collapsed groups; their spaces are dropped, unless peeked (the one id a
 * jump opened): then they stay and group.peeked is true. A machine with no groups is untouched:
 * with none anywhere the tree itself comes back.
 */
export function withGroupHeaders(tree, meta, { collapsed = new Set(), peeked = null } = {}) {
  const all = groupsOf(meta);
  if (!all.length) return tree;
  const shut = collapsed instanceof Set ? collapsed : new Set(collapsed ?? []);
  const machines = [...new Set(tree.map((n) => mach(n.machine)))];
  const out = [];
  for (const m of machines) {
    const nodes = tree.filter((n) => mach(n.machine) === m);
    const gs = all.filter((g) => g.machine === m);
    if (!gs.length) { out.push(...nodes); continue; }
    const ids = new Set(gs.map((g) => g.id));
    const fams = new Map([...gs.map((g) => g.id), null].map((id) => [id, []]));
    let fam = null;
    for (const n of nodes) {
      if (n.depth > 0 && fam) { fam.push(n); continue; }
      const gid = groupOf(meta, tree, n.id);
      fam = fams.get(ids.has(gid) ? gid : null);
      fam.push(n);
    }
    const section = (id, name, ungrouped, minimized) => {
      const body = fams.get(id);
      const isShut = !ungrouped && shut.has(id);
      const isPeek = isShut && peeked === id;
      out.push({
        id: ungrouped ? `group:ungrouped:${m ?? ""}` : `group:${id}`, depth: 0, machine: m,
        group: {
          id, name, collapsed: isShut, peeked: isPeek, minimized, counts: statusSummary(body.flatMap((n) => n.agents ?? [])),
          ...(ungrouped ? { ungrouped: true } : {}),
        },
      });
      if (!isShut || isPeek) out.push(...body);
    };
    for (const g of gs) section(g.id, g.name, false, g.minimized);
    section(null, "Ungrouped", true, false);
  }
  return out;
}
