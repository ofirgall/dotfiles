// The row drag of the sidebar's lists, apart from what it moves: a press on a row, the pointer over
// other rows and headers, the release. A mode hands over `targets(from, hit)`, which says what a
// hit would do (a target object, or null: no drop here), and does the drop itself with the result
// of release(). Spaces mode (spaceTargets, planSpaceDrop) and Chats mode (chats-drag.js) both use it.
//
//   hit = { kind: "row" | "header", id, x?, width?, zone?, ...whatever the mode's targets read (machine, group) }
//   `zone` is added here for a row: "nest" past NEST_ZONE of its width (the right third), else "place".
// Pure: no gpui, no host calls.

import { dropNesting } from "./worktree-spaces.js";

// A drag past this share of a row's width drops under that row (nests it).
export const NEST_ZONE = 2 / 3;

export function makeDrag({ targets, nestZone = NEST_ZONE }) {
  let from = null;
  let over = null;

  const zoneOf = (hit) => (hit.kind === "row" && Number.isFinite(hit.x) && hit.width > 0 && hit.x > hit.width * nestZone ? "nest" : "place");
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const reset = () => { from = null; over = null; };

  return {
    get from() { return from; },
    get over() { return over; },

    // A press on row `id`: a drag may start. Its own row is the current target (nothing drops).
    press(id) {
      from = id;
      over = targets(id, { kind: "row", id, zone: "place" });
    },

    // The pointer is over a row or header; true when what a drop would do changed (redraw).
    hover(hit) {
      if (from === null) return false;
      const next = targets(from, { ...hit, zone: hit.zone ?? zoneOf(hit) }) ?? null;
      if (same(next, over)) return false;
      over = next;
      return true;
    },

    // The pointer left a header it lit.
    leave(kind, id) {
      if (over && over.kind === kind && over.id === id) { over = null; return true; }
      return false;
    },

    // The press ended on `hit`: { from, target, click } and the drag is over, or null when nothing
    // was pressed or the drop is refused. `click`: released on the row it was pressed on.
    release(hit) {
      const f = from;
      if (f === null) return null;
      let target = null;
      let click = false;
      if (hit.kind === "row") {
        if (hit.id === f) click = true;
        else if (over && over.kind === "row" && over.id === hit.id) target = over;
      } else target = targets(f, hit) ?? null;
      reset();
      return target || click ? { from: f, target, click } : null;
    },

    cancel() { reset(); },

    // "nest" | "place" when row `id` is the one a drop would land on, else null.
    mark(id) {
      if (from === null || !over || over.kind !== "row" || over.id !== id || id === from) return null;
      return over.nest ? "nest" : "place";
    },

    // The dragged row fades while the pointer is off it.
    faded(id) { return from === id && !(over && over.kind === "row" && over.id === id); },

    // Whether header `id` would take a drop now (lit).
    lit(id) { return Boolean(over && over.kind === "header" && over.id === id); },
  };
}

// ---- Spaces mode

/**
 * The targets of the Spaces list. `world()` -> { spaces } (the app's spaces).
 * A row takes a drop from a space of its own machine (`nest`: past the nest zone and not on itself);
 * a header (hit: { id, machine, group }) takes a space of its machine.
 */
export function spaceTargets(world) {
  return (from, hit) => {
    const { spaces } = world();
    const source = spaces.find((x) => x.id === from);
    if (!source) return null;
    const machine = (source.machine ?? null);
    if (hit.kind === "row") {
      const onto = spaces.find((x) => x.id === hit.id);
      if (!onto || (onto.machine ?? null) !== machine) return null;
      return { kind: "row", id: hit.id, nest: hit.id !== from && hit.zone === "nest" };
    }
    return (hit.machine ?? null) === machine ? { kind: "header", id: hit.id, group: hit.group ?? null } : null;
  };
}

/**
 * What dropping space `from` on row `onto` does (the Spaces list's dropSpace): { nest: { parent } | null,
 * move: the 1-based space.move index | null }, or null when nothing happens (`under`, onto the right
 * side, and no nesting is possible). `tree`: the tree's nodes { id, depth, parent }; `ids`: the app's
 * space ids in order.
 */
export function planSpaceDrop({ tree, ids, from, onto, under }) {
  const nest = dropNesting(tree, from, onto, under);
  if (under && !nest) return null;
  const at = ids.indexOf(onto), was = ids.indexOf(from);
  if (at === -1 || was === -1) return { nest: nest ?? null, move: null };
  // Under: right after the space (indexes count with `from` taken out); else in its place.
  const index = under ? (was < at ? at : at + 1) : at;
  return { nest: nest ?? null, move: index !== was ? index + 1 : null };
}
