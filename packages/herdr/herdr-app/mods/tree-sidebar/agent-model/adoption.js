// The labels a client puts on a terminal so the desktop app adopts it into a space
// (the contract of `desktop-adopt-phone-spaces`, documented in docs/labels.md), and
// the "new space" mark (`herdr.fresh`) helpers. Pure.

/** Label names of the adoption contract. */
export const LABELS = {
  space: "herdr.space",
  tab: "herdr.tab",
  spaceName: "herdr.space.name",
  tabName: "herdr.tab.name",
  parent: "herdr.space.parent",
  fresh: "herdr.fresh",
};

const SUFFIX = 36 ** 4;
let lastId = "";

/**
 * A new space/tab id: `m<base36 ms><4 random base36>`. Never starts with `adopt:`
 * (the app's own derived ids do), and two ids minted in one millisecond differ.
 * @param {number} [now] epoch ms
 * @param {() => number} [random] in [0, 1)
 * @returns {string}
 */
export function newAdoptionId(now = Date.now(), random = Math.random) {
  const stamp = Math.floor(now).toString(36);
  let n = Math.min(SUFFIX - 1, Math.max(0, Math.floor(random() * SUFFIX)));
  let id = "";
  for (let i = 0; i < SUFFIX; i++) {
    id = `m${stamp}${n.toString(36).padStart(4, "0")}`;
    if (id !== lastId) break;
    n = (n + 1) % SUFFIX;
  }
  lastId = id;
  return id;
}

/**
 * The label map for a terminal that should join (or make) a space. Empty optional
 * values are left out. `herdr.placed` is never in it: that is the app's own.
 * `fresh` is who made a new space (for example `"phone"`), written as `herdr.fresh`;
 * pass it only for the first terminal of a space the client mints.
 * @param {{ space: string, tab?: string, spaceName?: string, tabName?: string, parent?: string, fresh?: string }} spec
 * @returns {{ [label: string]: string }}
 */
export function adoptionLabels({ space, tab, spaceName, tabName, parent, fresh }) {
  /** @type {{ [label: string]: string }} */
  const out = { [LABELS.space]: space };
  const optional = [[LABELS.tab, tab], [LABELS.spaceName, spaceName], [LABELS.tabName, tabName], [LABELS.parent, parent], [LABELS.fresh, fresh]];
  for (const [label, value] of optional) if (typeof value === "string" && value !== "") out[/** @type {string} */ (label)] = value;
  return out;
}

/** Whether a terminal's labels mark its space new (non-empty `herdr.fresh`). @param {{ [label: string]: string } | null | undefined} labels */
export const isFresh = (labels) => typeof labels?.[LABELS.fresh] === "string" && labels[LABELS.fresh] !== "";

/** @typedef {{ id?: string, address?: string, machine?: string | null, labels?: { [label: string]: string } | null }} TerminalLike */

/** A terminal's address as `hc label` takes it: `<machine>/<id>` for a remote one. @param {TerminalLike} t */
const addressOf = (t) => {
  const id = t.address ?? t.id ?? "";
  return t.machine && !id.includes("/") ? `${t.machine}/${id}` : id;
};

/**
 * The spaces that are new, with the addresses of the terminals carrying the mark.
 * A space key is the terminal's `herdr.space`, prefixed `<machine>/` for a terminal
 * on another machine, as the app shows space ids. A space is new while any of its
 * terminals carries `herdr.fresh`.
 * @param {TerminalLike[]} terminals
 * @returns {{ [space: string]: string[] }}
 */
export function freshSpaces(terminals) {
  /** @type {{ [space: string]: string[] }} */
  const out = {};
  for (const t of terminals ?? []) {
    const space = t.labels?.[LABELS.space];
    if (!space || !isFresh(t.labels)) continue;
    const key = t.machine && !space.startsWith(`${t.machine}/`) ? `${t.machine}/${space}` : space;
    (out[key] = out[key] || []).push(addressOf(t));
  }
  return out;
}

/**
 * The addresses whose mark to clear (`hc label <address> herdr.fresh=`) once
 * `activeSpace` is the space shown: that space's, or `[]` when it isn't new.
 * @param {{ [space: string]: string[] }} fresh `freshSpaces` output
 * @param {string | null | undefined} activeSpace
 * @returns {string[]}
 */
export function seenFresh(fresh, activeSpace) {
  return activeSpace && fresh && Object.prototype.hasOwnProperty.call(fresh, activeSpace) ? [...fresh[activeSpace]] : [];
}

// Nesting and pending spaces: what the desktop's `adopt_layout` (src/window.rs) does with a labeled
// terminal, as pure functions for the nesting mod and the phone.

/** @typedef {{ id?: string, machine?: string | null, tabs?: { id?: string }[] }} SpaceRow */
/** @typedef {TerminalLike & { cwd?: string | null, foreground?: { cwd?: string | null } | null }} TerminalAt */

const text = (v) => (typeof v === "string" ? v : "");
const qualified = (machine, id) => (machine && id ? `${machine}/${id}` : id);
const localOf = (machine, id) => (machine && id.startsWith(`${machine}/`) ? id.slice(machine.length + 1) : id);
/** The terminal's live folder, as the app reads it: the foreground program's, else the terminal's. @param {TerminalAt} t */
const folderOf = (t) => text(t.foreground?.cwd) || text(t.cwd);

/**
 * Parent requests to record in `herdr.space-meta` (`withWorktreeSpace`): one entry for each space
 * that has no meta entry (a user's `root: true`, re-parent or earlier write wins), whose first
 * terminal carries `herdr.space.parent`, and whose parent is a listed space on the same machine.
 * Ids are the app's space ids (`<machine>/<id>` on another machine). `folder` is the linked
 * worktree the terminal stands in, when `checkouts` (`worktrees.parseWorktrees` of its repo) say
 * so; the entry then has it, as the worktree moves write it.
 * @param {any} meta the `herdr.space-meta` value
 * @param {SpaceRow[]} spaces the app's spaces
 * @param {TerminalAt[]} terminals every terminal, in the app's order
 * @param {{ path: string, main?: boolean }[]} [checkouts]
 * @returns {{ id: string, parent: string, folder?: string }[]}
 */
export function adoptionNesting(meta, spaces, terminals, checkouts = []) {
  const entries = meta && typeof meta === "object" && meta.spaces && typeof meta.spaces === "object" && !Array.isArray(meta.spaces) ? meta.spaces : {};
  const byId = new Map((spaces ?? []).filter((s) => s && s.id).map((s) => [/** @type {string} */ (s.id), s]));
  /** @type {Map<string, TerminalAt>} */
  const first = new Map();
  for (const t of terminals ?? []) {
    const local = text(t.labels?.[LABELS.space]);
    if (!local) continue;
    const id = qualified(t.machine, localOf(t.machine ?? null, local));
    if (!first.has(id)) first.set(id, t);
  }
  /** @type {{ id: string, parent: string, folder?: string }[]} */
  const out = [];
  for (const [id, t] of first) {
    const space = byId.get(id);
    const asked = text(t.labels?.[LABELS.parent]);
    if (!space || !asked || Object.prototype.hasOwnProperty.call(entries, id)) continue;
    const parent = qualified(t.machine, localOf(t.machine ?? null, asked));
    const up = byId.get(parent);
    if (!up || parent === id || (up.machine ?? null) !== (space.machine ?? null)) continue;
    const at = folderOf(t).replace(/\\/g, "/");
    const inside = (/** @type {string} */ dir) => at === dir || at.startsWith(`${dir}/`);
    let top = "";
    for (const c of checkouts ?? []) {
      const dir = text(c?.path).replace(/\\/g, "/");
      if (c && !c.main && dir && at && inside(dir) && dir.length > top.length) top = c.path;
    }
    out.push(top ? { id, parent, folder: top } : { id, parent });
  }
  return out;
}

/**
 * The spaces and tabs a labeled terminal will make once a desktop adopts it, by the rule of
 * `adopt_layout`: a terminal with a non-empty `herdr.space` and no pane yet joins that space; an
 * unknown space is made, named from `herdr.space.name` (else unnamed, called after `folder`, the
 * terminal's live folder); an unknown tab is made unselected, named from `herdr.tab.name` (else
 * unnamed); a known tab is split. Names come from the first terminal in address order (the order
 * reconcile adopts in) and only where something is made. A terminal with no `herdr.tab` is a tab
 * of its own, `adopt:tb:<terminal>`. Ids are the app's (`<machine>/<id>` on another machine).
 * @param {{ spaces?: (SpaceRow & { tabs?: { id?: string, panes?: any[] }[] })[], panes?: { terminal?: string | null }[] } | SpaceRow[] | null | undefined} layout
 *   the app's spaces (an array, or `{ spaces, panes }`); a terminal in `panes` is already placed
 * @param {TerminalAt[]} terminals
 * @returns {{ id: string, machine: string | null, exists: boolean, name: string | null, folder: string, tabs: { id: string, exists: boolean, name: string | null, terminals: string[] }[] }[]}
 */
export function pendingSpaces(layout, terminals) {
  const spaces = Array.isArray(layout) ? layout : layout?.spaces ?? [];
  const placed = new Set((Array.isArray(layout) ? [] : layout?.panes ?? []).map((p) => p?.terminal).filter(Boolean));
  const spaceById = new Map(spaces.filter((s) => s && s.id).map((s) => [/** @type {string} */ (s.id), s]));
  const known = new Set();
  for (const s of spaces) for (const tab of s?.tabs ?? []) {
    if (tab?.id) known.add(tab.id);
    for (const p of /** @type {any} */ (tab)?.panes ?? []) if (p?.terminal) placed.add(p.terminal);
  }
  const rows = [...(terminals ?? [])]
    .filter((t) => text(t.labels?.[LABELS.space]) && !placed.has(addressOf(t)))
    .sort((a, b) => (addressOf(a) < addressOf(b) ? -1 : addressOf(a) > addressOf(b) ? 1 : 0));
  /** @type {Map<string, any>} */
  const out = new Map();
  for (const t of rows) {
    const machine = t.machine ?? null;
    const address = addressOf(t);
    const id = qualified(machine, localOf(machine, text(t.labels?.[LABELS.space])));
    let space = out.get(id);
    if (!space) {
      const exists = spaceById.has(id);
      space = { id, machine, exists, name: null, folder: "", tabs: [] };
      out.set(id, space);
      if (!exists) {
        space.name = text(t.labels?.[LABELS.spaceName]) || null;
        space.folder = folderOf(t);
      }
    }
    const label = text(t.labels?.[LABELS.tab]);
    const local = address.includes("/") && machine ? localOf(machine, address) : address;
    const tabId = label ? qualified(machine, localOf(machine, label)) : qualified(machine, `adopt:tb:${local}`);
    let tab = space.tabs.find((x) => x.id === tabId);
    if (!tab) {
      const exists = known.has(tabId);
      tab = { id: tabId, exists, name: exists ? null : text(t.labels?.[LABELS.tabName]) || null, terminals: [] };
      space.tabs.push(tab);
    }
    tab.terminals.push(address);
  }
  return [...out.values()];
}
