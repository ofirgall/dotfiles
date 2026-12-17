// Spaces that another client (the phone's host) made through labels: where they nest and whether
// they are new. The decisions are pure; main.js applies them. Package helpers: agent-model/adoption.js.
import { adoptionNesting, freshSpaces, seenFresh } from "./agent-model/adoption.js";
import { withNesting, withWorktreeSpace } from "./agent-model/space-meta.js";

// terminals() addresses a remote terminal `<machine>/<t>`; the package reads `machine` as well.
export function withMachines(terminals) {
  return (terminals ?? []).map((t) => {
    if (t.machine || typeof t.address !== "string" || !t.address.includes("/")) return t;
    return { ...t, machine: t.address.slice(0, t.address.indexOf("/")) };
  });
}

/** Parent requests to apply now: `[{ id, parent, folder? }]`, for spaces with no meta entry. */
export function nestingRequests(meta, spaces, terminals, checkouts) {
  return adoptionNesting(meta, spaces, withMachines(terminals), checkouts);
}

/**
 * What `updateMeta` writes for one request: the value with the space nested, or undefined (no
 * write) once the space has any entry, so a user's un-nesting or re-parenting wins and two
 * windows write once.
 */
export function applyNesting(value, { id, parent, folder }) {
  const spaces = value && typeof value === "object" && value.spaces && typeof value.spaces === "object" ? value.spaces : {};
  if (Object.prototype.hasOwnProperty.call(spaces, id)) return undefined;
  return folder ? withWorktreeSpace(value, id, parent, folder) : withNesting(value, id, parent);
}

/** `{ <app space id>: [terminal address] }` of the spaces carrying `herdr.fresh`. */
export function freshMarks(terminals) {
  return freshSpaces(withMachines(terminals));
}

/** A card is new when its folder is an unseen ez checkout, or its space carries a phone mark. */
export function isFreshCard(space, ezFolders, marks) {
  return Boolean((space.folder && ezFolders.has(space.folder)) || Object.prototype.hasOwnProperty.call(marks, space.id));
}

/** The `hc label` arguments that clear the marks of the active space (selecting it is the only trigger). */
export function clearCommands(marks, activeId) {
  return seenFresh(marks, activeId).map((address) => ["label", address, "herdr.fresh="]);
}
