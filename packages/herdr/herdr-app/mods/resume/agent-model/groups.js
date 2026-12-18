// Groups: named, ordered buckets, kept as `groups: [{ id, name, machine?, minimized? }]` (array
// order = drawn order) next to an entries map (`spaces` in herdr.space-meta, `chats` in
// herdr.conversations) whose entries carry `group`. The functions take the entries' key
// (`key`, default "spaces") so both documents share them; `space-meta.js` re-exports them.
// Every `with*` writer returns a new value, keeps fields it does not know, and is meant for
// `doc.update`. Pure.

/** The document key of an entries map: `spaces` (herdr.space-meta) or `chats` (herdr.conversations). */
export const SPACES = "spaces";
export const CHATS = "chats";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const mach = (m) => m ?? null;
const base = (value) => {
  const meta = isObj(value) ? { ...value } : { v: 1 };
  meta.v ??= 1;
  return meta;
};
const listOf = (meta) => (Array.isArray(meta?.groups) ? meta.groups : []);

/** The entries map under `key` (an empty object when missing or not an object). */
export const entriesOf = (meta, key = SPACES) => {
  const s = meta && typeof meta === "object" ? meta[key] : null;
  return isObj(s) ? s : {};
};

/**
 * The doc's groups in drawn order, as { id, name, machine (null: this computer), minimized };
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

/** What `doc.update` writes: entries `ids` in group `groupId` (null: no group); entries left empty are dropped. */
export function withGroup(value, ids, groupId, key = SPACES) {
  const meta = base(value);
  meta[key] = { ...entriesOf(meta, key) };
  for (const id of ids) {
    const entry = { ...(meta[key][id] ?? {}) };
    if (typeof groupId === "string" && groupId) entry.group = groupId; else delete entry.group;
    if (Object.keys(entry).length) meta[key][id] = entry; else delete meta[key][id];
  }
  return meta;
}

/** A family into a group: its root (family[0]) stores `groupId`, the nested spaces lose any of their own (D1). */
export function withFamilyGroup(value, family, groupId, key = SPACES) {
  return withGroup(withGroup(value, family.slice(1), null, key), family.slice(0, 1), groupId, key);
}

/**
 * Appends a group { id, name } (the value unchanged for an empty name or a known id). The
 * spaces document also stores its `machine`; the conversations document is per machine and does not.
 */
export function withNewGroup(value, { id, name, machine = null }, key = SPACES) {
  const clean = String(name ?? "").trim();
  if (!clean || !id || listOf(value).some((g) => g?.id === id)) return value;
  const meta = base(value);
  meta.groups = [...listOf(meta), key === SPACES ? { id, name: clean, machine: mach(machine), minimized: false } : { id, name: clean }];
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

/** Deletes group `id` and clears it from every entry, which falls back to no group. */
export function withoutGroup(value, id, key = SPACES) {
  const meta = base(value);
  meta.groups = listOf(meta).filter((g) => g?.id !== id);
  meta[key] = { ...entriesOf(meta, key) };
  for (const [sid, v] of Object.entries(meta[key])) {
    if (!isObj(v) || v.group !== id) continue;
    const entry = { ...v };
    delete entry.group;
    if (Object.keys(entry).length) meta[key][sid] = entry; else delete meta[key][sid];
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
 * The groups in a new drawn order. `order` lists group ids (or `{ id, name }` for a group the doc
 * does not hold yet, such as an automatic one being placed); listed groups come first in that
 * order, the doc's other groups follow in their old order. Unknown plain ids are skipped. Stored
 * fields (`minimized`, ...) are kept.
 */
export function withGroupOrder(value, order) {
  const meta = base(value);
  const old = listOf(meta);
  const byId = new Map(old.filter((g) => isObj(g) && typeof g.id === "string").map((g) => [g.id, g]));
  const out = [];
  const used = new Set();
  for (const o of order ?? []) {
    const id = typeof o === "string" ? o : o?.id;
    if (!id || used.has(id)) continue;
    let g = byId.get(id);
    if (!g && isObj(o) && typeof o.name === "string" && o.name.trim()) g = { id, name: o.name.trim() };
    if (!g) continue;
    used.add(id);
    out.push(g);
  }
  meta.groups = [...out, ...old.filter((g) => !(isObj(g) && used.has(g.id)))];
  return meta;
}
