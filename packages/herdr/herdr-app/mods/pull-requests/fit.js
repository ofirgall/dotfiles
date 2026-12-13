// The PR block's height against its content. Pure.

/**
 * The block height (layout px) for a fit: never taller than its content (`want`). It follows the
 * content while the block sits at the last fit (`last`) or is sized by weight; a block dragged
 * smaller stays so, and one dragged taller comes back to the content. Null: leave it.
 */
export function fitHeight(size, want, last) {
  if (!(want > 0)) return null;
  const px = size?.px;
  if (typeof px !== "number" || px === last || px > want) return px === want ? null : want;
  return null;
}
