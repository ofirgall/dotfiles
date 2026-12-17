// Chats mode's drag: what dropping a row would do (targets for drag.js) and the document write of a
// drop (dropWrite). Pure. Rows and cards are build()'s (agent-model/conversations.js).
//
//   row, right third of another row  -> nest under it
//   row, rest of another row         -> take its place (reorder, or unnest and join its group)
//   card header                      -> move into that group
// Across machines, from or onto a row that cannot be organised (no session) or is offline: refused.

import { chatKey } from "./agent-model/conversations-doc.js";
import * as doc from "./agent-model/conversations-doc.js";

/** `world()` -> { rows: Map<rowId, ChatRow>, cards: Map<cardId, Card> } of the list as drawn. */
export function chatTargets(world) {
  return (from, hit) => {
    const { rows, cards } = world();
    const src = rows.get(from);
    if (!src || !src.organisable || src.offline) return null;
    if (hit.kind === "row") {
      const onto = rows.get(hit.id);
      if (!onto || onto.machine !== src.machine || !onto.organisable || onto.offline) return null;
      if (onto.id === src.id) return { kind: "row", id: onto.id, nest: false };
      // Nesting a chat under one of its own descendants would be a cycle.
      if (hit.zone === "nest" && descendant(rows, onto, src)) return null;
      return { kind: "row", id: onto.id, nest: hit.zone === "nest" };
    }
    const card = cards.get(hit.id);
    if (!card || card.machine !== src.machine || card.offline) return null;
    if (card.kind !== "repo" && card.kind !== "group") return null;
    return { kind: "header", id: card.id, group: card.group };
  };
}

// Whether `row` hangs, at any depth, under `ancestor`.
function descendant(rows, row, ancestor) {
  const byKey = new Map([...rows.values()].map((r) => [r.key, r]));
  const seen = new Set();
  for (let k = row.parent; k && !seen.has(k); k = byKey.get(k)?.parent) {
    if (k === ancestor.key) return true;
    seen.add(k);
  }
  return false;
}

/**
 * The document write of a drop: `{ write(value) -> value, what }`, or null when nothing changes.
 * `rows`/`cards`: the maps of chatTargets' world; `from`: the dragged row's id; `target`: what
 * chatTargets answered (drag.release's `target`).
 */
export function dropWrite({ rows, cards, from, target }) {
  const src = rows.get(from);
  if (!src || !target) return null;
  const key = src.key;
  if (target.kind === "header") {
    const card = cards.get(target.id);
    if (!card) return null;
    // Already a top-level row of that card: nothing to do.
    if (src.cardId === card.id && src.depth === 0) return null;
    return { what: `move ${key} to ${card.title}`, write: (v) => doc.withMoveToGroup(v, key, card.group, { detach: src.depth > 0, name: card.title }) };
  }
  const onto = rows.get(target.id);
  if (!onto || onto.id === src.id) return null;
  if (target.nest) {
    if (src.parent === onto.key) return null;
    return { what: `nest ${key} under ${onto.key}`, write: (v) => doc.withParent(v, key, onto.key) };
  }
  // Take onto's place: among onto's siblings, in onto's card.
  const card = cards.get(onto.cardId);
  const siblings = card.rows.filter((r) => r.kind === "chat" && r.organisable && r.parent === onto.parent && r.depth === onto.depth && r.id !== src.id).map((r) => r.key);
  const at = siblings.indexOf(onto.key);
  // Moving down inside its own level: after the row it was dropped on; else before it.
  const ownLevel = src.cardId === onto.cardId && src.parent === onto.parent;
  const was = ownLevel ? card.rows.filter((r) => r.kind === "chat" && r.organisable && r.parent === onto.parent && r.depth === onto.depth).findIndex((r) => r.id === src.id) : -1;
  const ontoIndex = ownLevel ? card.rows.filter((r) => r.kind === "chat" && r.organisable && r.parent === onto.parent && r.depth === onto.depth).findIndex((r) => r.id === onto.id) : -1;
  const insert = ownLevel && was !== -1 && was < ontoIndex ? at + 1 : at;
  const order = [...siblings.slice(0, insert), key, ...siblings.slice(insert)];
  const sameCard = src.cardId === onto.cardId;
  return {
    what: `place ${key} at ${onto.key}`,
    write: (v) => {
      let next = v;
      if (onto.depth > 0) { if (src.parent !== onto.parent) next = doc.withParent(next, key, onto.parent); }
      else {
        if (src.depth > 0) next = doc.withParent(next, key, false);
        if (!sameCard) next = doc.withMoveToGroup(next, key, card.group, { detach: false, name: card.title });
      }
      return doc.withOrder(next, order);
    },
  };
}
