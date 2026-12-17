// Nesting of spaces: worktrees under their repo's main space, or under a space the meta names. Pure.

/**
 * @template T
 * @param {T[]} items
 * @param {{ idOf: (item: T) => string, gitOf: (item: T) => ({ repo: any, linked?: boolean } | null | undefined), parentOf?: (item: T) => (string | false | null | undefined) }} fns
 * @returns {{ item: T, depth: number, last: boolean, parent: string | null }[]}
 *
 * nestSpaces(items, { idOf, gitOf, parentOf }) -> [{ item, depth, last, parent }] in display order.
 *
 * A space whose `parentOf(item)` is false stays a root (dragged out of its nesting). Otherwise
 * a space hangs under the space `parentOf(item)` names (a worktree an agent moved into, made a
 * space of its own under the space it started in), when that space is listed and no loop
 * forms; otherwise a linked worktree hangs under the first main checkout of its repo; the
 * rest are roots. Children keep the items' order. `last`: the last among its siblings
 * (roots: true, as a main space closes its own group).
 */
export function nestSpaces(items, { idOf, gitOf, parentOf = (_item) => null }) {
  const byId = new Map(items.map((it) => [idOf(it), it]));
  const mainOf = new Map(); // repo -> the first main checkout's id
  for (const it of items) {
    const g = gitOf(it);
    if (g && !g.linked && !mainOf.has(g.repo)) mainOf.set(g.repo, idOf(it));
  }
  const up = new Map();
  for (const it of items) {
    const id = idOf(it);
    const p = parentOf(it);
    if (p === false) continue; // dragged out of its nesting: a root
    if (p && p !== id && byId.has(p)) { up.set(id, p); continue; }
    const g = gitOf(it);
    if (g && g.linked && mainOf.has(g.repo)) up.set(id, mainOf.get(g.repo));
  }
  // A loop (a names b, b names a) is cut where it closes: that space becomes a root.
  for (const it of items) {
    const seen = new Set([idOf(it)]);
    for (let at = up.get(idOf(it)); at !== undefined; at = up.get(at)) {
      if (seen.has(at)) { up.delete(idOf(it)); break; }
      seen.add(at);
    }
  }
  const kids = new Map();
  const roots = [];
  for (const it of items) {
    const p = up.get(idOf(it));
    if (p === undefined) roots.push(it);
    else (kids.get(p) ?? kids.set(p, []).get(p)).push(it);
  }
  const out = [];
  const walk = (it, depth, last, parent) => {
    out.push({ item: it, depth, last, parent });
    const list = kids.get(idOf(it)) ?? [];
    list.forEach((k, i) => walk(k, depth + 1, i === list.length - 1, idOf(it)));
  };
  for (const r of roots) walk(r, 0, true, null);
  return out;
}
