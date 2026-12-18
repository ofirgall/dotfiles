// The `herdr.conversations` document (one per machine): how a person organised that machine's
// conversations (agent sessions). Pure readers and `with*` writers, used unchanged by the desktop
// mods and the phone. A writer returns a new value, keeps fields it does not know, drops entries
// left empty, and is meant for `doc.update` (compare-and-set, 3 tries). Schema, in docs/documents.md:
//
//   { v: 1,
//     chats:  { "<agent>:<session id>": { group?, parent?, root?, pinned?(ms), archived?(ms), title?, order? } },
//     groups: [{ id, name, minimized? }],        // drawn order; user groups `g-…`, automatic `repo:<key>`
//     migrated?: { pins: ms } }
//
// Writers refuse a document with a higher `v` than this module knows: they return the value they
// were given (same reference), so `next === value` means "not written". Clients can ask first
// with `writable(value)`. To get pruning on every write, build the updater with `updater`.

import { canWrite } from "./docs.js";
import { isPinned } from "./status.js";
import { MAX_DOC_BYTES, utf8Length } from "./pull-requests.js";
import {
  CHATS, entriesOf, groupsOf, newGroupId, withGroup, withGroupMinimized, withGroupOrder, withNewGroup, withRenamedGroup, withoutGroup,
} from "./groups.js";

export { newGroupId };

/** The schema version this module reads and writes. */
export const V = 1;

/** Archive-only entries older than this many days are pruned. */
export const ARCHIVE_DAYS = 90;

const DAY = 86400000;
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

/** The key of a conversation: `<agent>:<session id>`. */
export const chatKey = (agent, id) => `${agent}:${id}`;

/** `{ agent, id }` of a chat key, or null for anything else (a terminal-keyed row has no key in the document). */
export function parseChatKey(key) {
  const s = String(key ?? "");
  const i = s.indexOf(":");
  return i > 0 && i < s.length - 1 ? { agent: s.slice(0, i), id: s.slice(i + 1) } : null;
}

/** The id of an automatic group: `repo:<key>`. */
export const autoGroupId = (repoKey) => `repo:${repoKey}`;
/** Whether a group id is automatic (an id of the document's `groups` that stands for a repo). */
export const isAutoGroup = (id) => typeof id === "string" && id.startsWith("repo:");

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Per-chat organisation read from the document: key -> { group, parent, root, pinned, archived,
 * title, order }, every field null/false when absent; malformed entries and fields are dropped.
 * @returns {Map<string, { group: string | null, parent: string | null, root: boolean, pinned: number | null, archived: number | null, title: string | null, order: number | null }>}
 */
export function chatsOf(doc) {
  const out = new Map();
  for (const [key, e] of Object.entries(entriesOf(doc, CHATS))) {
    if (!isObj(e) || !parseChatKey(key)) continue;
    out.set(key, {
      group: typeof e.group === "string" && e.group ? e.group : null,
      parent: typeof e.parent === "string" && e.parent && e.parent !== key ? e.parent : null,
      root: e.root === true,
      pinned: num(e.pinned),
      archived: num(e.archived),
      title: typeof e.title === "string" && e.title.trim() ? e.title.trim() : null,
      order: num(e.order),
    });
  }
  return out;
}

/** The document's groups in drawn order: { id, name, minimized, auto }. */
export const chatGroupsOf = (doc) => groupsOf(doc).map((g) => ({ id: g.id, name: g.name, minimized: g.minimized, auto: isAutoGroup(g.id) }));

/** When the one-time pins migration ran (ms), or null. */
export const pinsMigratedAt = (doc) => num(isObj(doc?.migrated) ? doc.migrated.pins : null);

/** Whether a client may write: the document's `v` is not newer than this module's. */
export const writable = (value) => canWrite(value, V);

const base = (value) => {
  const doc = isObj(value) ? { ...value } : { v: V };
  doc.v ??= V;
  return doc;
};

// Applies `fn(entry) -> entry` to one chat's entry; an entry left empty is dropped.
function edit(value, key, fn) {
  if (!writable(value) || !parseChatKey(key)) return value;
  const doc = base(value);
  doc.chats = { ...entriesOf(doc, CHATS) };
  const entry = fn({ ...(isObj(doc.chats[key]) ? doc.chats[key] : {}) });
  if (Object.keys(entry).length) doc.chats[key] = entry; else delete doc.chats[key];
  return doc;
}

const guard = (value, fn) => (writable(value) ? fn(value) : value);

/** Pins chat `key` at `at` (ms): pinned chats are listed in pin order. A chat already pinned keeps its time. */
export const withPin = (value, key, at) => edit(value, key, (e) => (num(e.pinned) !== null ? e : { ...e, pinned: at }));
/** Unpins chat `key`. */
export const withUnpin = (value, key) => edit(value, key, (e) => { delete e.pinned; return e; });
/** Archives chat `key` at `at` (ms). */
export const withArchived = (value, key, at) => edit(value, key, (e) => ({ ...e, archived: at }));
/** Clears the archive mark of chat `key` (resuming does this). */
export const withUnarchived = (value, key) => edit(value, key, (e) => { delete e.archived; return e; });
/** Renames chat `key`; an empty title goes back to the session's own. */
export const withTitle = (value, key, title) => edit(value, key, (e) => {
  const t = String(title ?? "").trim();
  if (t) e.title = t; else delete e.title;
  return e;
});

/**
 * Nests chat `key` under chat `parent` (a key); `false` detaches it (`root: true`: it stays at the
 * top even when it is a fork); `null` clears both and the fork lineage applies again. Nesting
 * under itself is ignored. Moving a chat gives it no order of its own.
 */
export const withParent = (value, key, parent) => edit(value, key, (e) => {
  if (parent === key) return e;
  delete e.parent;
  delete e.root;
  delete e.order;
  if (parent === false) e.root = true;
  else if (typeof parent === "string" && parent && parseChatKey(parent)) e.parent = parent;
  return e;
});

/** `root` on or off for chat `key` (see `withParent`). */
export const withRoot = (value, key, on) => edit(value, key, (e) => {
  if (on) { e.root = true; delete e.parent; } else delete e.root;
  return e;
});

/**
 * Puts chat `key` in group `groupId` (null: back to its automatic group). Only roots store their
 * group, so pass `{ detach: true }` for a chat that is nested (a fork or a manual child) to also
 * make it a root of the group. `name` is the display name for an automatic target group
 * (`repo:<key>`), which the document holds only once something is set on it. The chat's manual
 * order belongs to its old group and is cleared.
 */
/** @param {any} value @param {string} key @param {string | null} groupId @param {{ detach?: boolean, name?: string }} [opts] */
export function withMoveToGroup(value, key, groupId, { detach = false, name } = {}) {
  if (!writable(value) || !parseChatKey(key)) return value;
  let doc = edit(value, key, (e) => {
    delete e.order;
    if (typeof groupId === "string" && groupId) e.group = groupId; else delete e.group;
    if (detach) { delete e.parent; e.root = true; }
    return e;
  });
  if (isAutoGroup(groupId) && !groupsOf(doc).some((g) => g.id === groupId)) doc = withNewGroup(doc, { id: groupId, name: name || groupId.slice(5).split("/").pop() || groupId }, CHATS);
  return doc;
}

/**
 * Sets the manual order of `keys` (the chats of one level of one group, top to bottom): each gets
 * order 1, 2, 3 ... in that sequence. Chats the list leaves out keep theirs.
 */
export function withOrder(value, keys) {
  return guard(value, () => {
    let doc = value;
    (keys ?? []).forEach((k, i) => { doc = edit(doc, k, (e) => ({ ...e, order: i + 1 })); });
    return doc;
  });
}

/** A new user group (`id` from `newGroupId()`, made once outside the update function); unchanged for an empty name or known id. */
export const withNewChatGroup = (value, { id, name }) => guard(value, () => withNewGroup(value, { id, name }, CHATS));
/** Renames a group in the document (user or automatic). To rename an automatic group that is not there yet, see `withRenamedAutoGroup`. */
export const withRenamedChatGroup = (value, id, name) => guard(value, () => withRenamedGroup(value, id, name));
/** Deletes a group; its chats fall back to their automatic groups. */
export const withoutChatGroup = (value, id) => guard(value, () => withoutGroup(value, id, CHATS));

/**
 * Folds or restores group `id`. An automatic group (`repo:…`) the document does not hold yet is
 * added (with `name`, its repo's name) so the flag has a place to live.
 */
/** @param {any} value @param {string} id @param {boolean} on @param {{ name?: string }} [opts] */
export function withChatGroupMinimized(value, id, on, { name } = {}) {
  return guard(value, () => {
    let doc = value;
    if (isAutoGroup(id) && !groupsOf(doc).some((g) => g.id === id)) {
      if (!on) return value;
      doc = withNewGroup(doc, { id, name: name || id.slice(5).split("/").pop() || id }, CHATS);
    }
    return withGroupMinimized(doc, id, on);
  });
}

/**
 * The groups of a card list in a new order: ids, or `{ id, name }` for automatic groups the
 * document does not hold yet (being placed by hand). See `withGroupOrder`.
 */
export const withChatGroupOrder = (value, order) => guard(value, () => withGroupOrder(value, order));

/**
 * Renaming an automatic group makes it yours: a user group `{ id: newId, name }` is created,
 * in the place the automatic group had in the list (else at the end), and `memberKeys` (the
 * conversations the automatic group shows as roots right now: `build()`'s card rows with
 * `depth` 0) are put in it. The automatic group's own entry is removed, so new conversations
 * of that repo get a fresh automatic group. `newId` is made once, outside the update function.
 */
export function withRenamedAutoGroup(value, autoId, newId, name, memberKeys) {
  const clean = String(name ?? "").trim();
  if (!writable(value) || !clean || !newId || groupsOf(value).some((g) => g.id === newId)) return value;
  let doc = base(value);
  const list = Array.isArray(doc.groups) ? doc.groups : [];
  const at = list.findIndex((g) => g?.id === autoId);
  const group = { id: newId, name: clean };
  doc.groups = at === -1 ? [...list, group] : list.map((g, i) => (i === at ? group : g));
  doc = withGroup(doc, (memberKeys ?? []).filter((k) => parseChatKey(k)), newId, CHATS);
  return doc;
}

/**
 * Pins to migrate from running terminals: `{ key: pinnedAt }` for each terminal that has a
 * non-empty `herdr.pinned` label and a `session`. The label holds no time, so every pin gets `now`
 * (ties show in key order). Terminals: `{ labels, session: { agent, id } }`.
 */
export function pinsFromTerminals(terminals, now) {
  const out = {};
  for (const t of terminals ?? []) {
    const s = t?.session;
    if (!isPinned(t?.labels) || !s || !s.agent || !s.id) continue;
    out[chatKey(s.agent, s.id)] = now;
  }
  return out;
}

/**
 * The one-time pins migration, for a create-only or compare-and-set write: adds `pins` (from
 * `pinsFromTerminals`) that the document does not already pin and sets `migrated.pins` to `now`.
 * Unchanged when already migrated (`pinsMigratedAt`).
 */
export function withPinsMigrated(value, pins, now) {
  if (!writable(value) || pinsMigratedAt(value) !== null) return value;
  let doc = base(value);
  for (const [key, at] of Object.entries(pins ?? {})) doc = withPin(doc, key, at);
  doc.migrated = { ...(isObj(doc.migrated) ? doc.migrated : {}), pins: now };
  return doc;
}

const archiveOnly = (e) => isObj(e) && Object.keys(e).length === 1 && typeof e.archived === "number";

/**
 * Prunes archive-only entries (the chat has only `archived`): those older than 90 days go, and
 * while the document is over `max` bytes the oldest of the rest go. Entries with `group`, `parent`,
 * `root`, `pinned`, `title` or `order` are never dropped. Returns the value itself when nothing
 * went, else a copy.
 */
/** @param {any} value @param {{ now?: number, max?: number }} [opts] */
export function fit(value, { now, max = MAX_DOC_BYTES } = {}) {
  const chats = entriesOf(value, CHATS);
  const cutoff = Number.isFinite(now) ? now - ARCHIVE_DAYS * DAY : -Infinity;
  const old = Object.entries(chats).filter(([, e]) => archiveOnly(e)).sort((a, b) => a[1].archived - b[1].archived || (a[0] < b[0] ? -1 : 1));
  const drop = new Set(old.filter(([, e]) => e.archived < cutoff).map(([k]) => k));
  const next = () => ({ ...value, chats: Object.fromEntries(Object.entries(chats).filter(([k]) => !drop.has(k))) });
  let out = drop.size ? next() : value;
  if (utf8Length(JSON.stringify(out)) > max) {
    for (const [k] of old) {
      if (drop.has(k)) continue;
      drop.add(k);
      out = next();
      if (utf8Length(JSON.stringify(out)) <= max) break;
    }
  }
  return out;
}

/**
 * The function for `doc.update`: applies `write` (one of the `with*` writers, already bound to
 * its arguments: `(v) => withPin(v, key, now)`) and then prunes (`fit`). Use it so the document
 * stays bounded on every write. A writer that changed nothing (a newer `v`, an unknown id, an empty
 * name) gives `undefined`, which `doc.update` takes as "leave the document alone".
 * @param {(value: any) => any} write
 * @param {number} now
 */
export const updater = (write, now) => (value) => {
  const next = write(value);
  return next === value ? undefined : fit(next, { now });
};
