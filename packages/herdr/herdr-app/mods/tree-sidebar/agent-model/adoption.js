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
