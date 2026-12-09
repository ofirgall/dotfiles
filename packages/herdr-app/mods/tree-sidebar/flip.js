// Reorder animation (FLIP) for lists drawn by a mod: when items of a list change order, each moved
// item is drawn once at its old place (an offset with a 0 ms transition, which snaps), and a frame
// later its offset goes back to 0 under a native `transition`, so it slides into its new place.
// Sizes come from `on_size_change`. Nothing runs between moves; the system's reduced motion is
// honored natively. tab-status/flip.js is a byte-identical copy: edit this one and copy it there.

export const SLIDE = { duration: 200, easing: "ease-out" };

/**
 * Where each item of `next` starts, as an offset from its new place: old position - new position,
 * along the list. Positions add up `size(id)` (0 when unknown) and `gap`. Null when the items in
 * both lists keep their relative order (additions and removals alone don't animate). Pure.
 */
export function offsetsFor(prev, next, size, gap = 0) {
  const inNext = new Set(next), inPrev = new Set(prev);
  const a = prev.filter((id) => inNext.has(id)), b = next.filter((id) => inPrev.has(id));
  if (a.length === b.length && a.every((id, i) => id === b[i])) return null;
  const at = (list) => {
    const out = new Map();
    let y = 0;
    for (const id of list) { out.set(id, y); y += (size(id) ?? 0) + gap; }
    return out;
  };
  const from = at(prev), to = at(next), out = new Map();
  for (const id of b) {
    const d = from.get(id) - to.get(id);
    if (d) out.set(id, d);
  }
  return out;
}

export class Flip {
  /** axis: "top" (a column) or "left" (a row). zoom(): settings().zoom, since sizes come in window px. */
  constructor(axis = "top", zoom = () => 1, policy = SLIDE) {
    this.axis = axis; this.zoom = zoom; this.policy = policy;
    this.orders = new Map(); this.gaps = new Map(); this.sizes = new Map(); this.offsets = new Map(); this.pending = false;
    this.crosses = new Map(); this.crossOffsets = new Map();
  }

  /** Call each render, before `item`, with a list's ids in drawn order. `cross` (optional): id ->
   *  its place on the other axis (an indent); an item whose place there changes slides there too. */
  list(key, ids, gap = 0, cross = null) {
    const prev = this.orders.get(key), prevCross = this.crosses.get(key);
    this.orders.set(key, ids);
    this.gaps.set(key, gap);
    if (cross) this.crosses.set(key, cross);
    if (!prev) return;
    if (cross && prevCross) {
      for (const id of ids) {
        const was = prevCross.get(id), now = cross.get(id);
        if (was != null && now != null && was !== now) { this.crossOffsets.set(`${key}\0${id}`, was - now); this.pending = true; }
      }
    }
    const d = offsetsFor(prev, ids, (id) => this.sizes.get(`${key}\0${id}`), gap);
    if (!d?.size) return;
    for (const [id, v] of d) this.offsets.set(`${key}\0${id}`, v);
    this.pending = true;
  }

  /** Wraps an item element (it needs an id): measures it, and draws its offset. `onSize` keeps an
   *  existing `on_size_change` handler, since an element takes one. */
  item(el, key, id, onSize) {
    const k = `${key}\0${id}`, off = this.offsets.get(k) ?? 0;
    if (this.crosses.has(key)) {
      const other = this.axis === "top" ? "left" : "top", coff = this.crossOffsets.get(k) ?? 0;
      el = el.relative()[other](coff).transition(other, coff ? 0 : this.policy);
    }
    return el.relative()[this.axis](off).transition(this.axis, off ? 0 : this.policy)
      .on_size_change((size, cx) => {
        this.sizes.set(k, (this.axis === "top" ? size.height : size.width) / (this.zoom() || 1));
        onSize?.(size, cx);
      });
  }

  /** Where item `id` of list `key` rests: { at, size } along the list (its own and earlier items'
   *  measured sizes and the gap), or null while one of them is unmeasured. For an indicator that
   *  slides to the selected item. */
  place(key, id) {
    const gap = this.gaps.get(key) ?? 0;
    let at = 0;
    for (const x of this.orders.get(key) ?? []) {
      const size = this.sizes.get(`${key}\0${x}`);
      if (size == null) return null;
      if (x === id) return { at, size };
      at += size + gap;
    }
    return null;
  }

  /** Call at the end of render: starts the slides of the moves this render found. */
  run(cx) {
    if (!this.pending) return;
    this.pending = false;
    cx.timer.after(20, (cx) => { this.offsets.clear(); this.crossOffsets.clear(); cx.notify(); });
  }
}
