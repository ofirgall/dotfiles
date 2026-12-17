// Names of the shared herdr-core documents, with their legacy `ofir.*` names,
// and the rules for reading and migrating them. Pure: takes a `makeDoc` result
// (hc-doc.js) where it needs to touch a document.

/** @typedef {{ value: any, version: number }} DocRead */

export const DOCS = {
  spaceMeta: { name: "herdr.space-meta", legacy: "ofir.space-meta" },
  pullRequests: { name: "herdr.pull-requests", legacy: "ofir.pull-requests" },
};

/**
 * Which document to read: the `herdr.*` one once it has ever been written
 * (version > 0), else the legacy one when it holds a value, else nothing.
 * @param {DocRead | null | undefined} current
 * @param {DocRead | null | undefined} legacy
 * @returns {{ value: any, source: "herdr" | "legacy" | "none" }}
 */
export function pick(current, legacy) {
  if (current && current.version > 0) return { value: current.value === undefined ? null : current.value, source: "herdr" };
  if (legacy && legacy.value !== null && legacy.value !== undefined) return { value: legacy.value, source: "legacy" };
  return { value: null, source: "none" };
}

/**
 * Whether a client that knows schema version `knownV` may write over `value`:
 * a document with a higher `v` was written by a newer client and is left alone.
 * @param {any} value
 * @param {number} knownV
 */
export function canWrite(value, knownV) {
  if (!value || typeof value !== "object") return true;
  const v = value.v;
  return !(typeof v === "number" && v > knownV);
}

/**
 * Copies the legacy document into the `herdr.*` one when that has never been
 * written, with a create-only write (version 0): a conflict means another
 * window created it first, which counts as done.
 * @param {{ get(name: string): Promise<DocRead>, set(name: string, value: any, version: number): Promise<{ version: number }> }} doc
 * @param {keyof typeof DOCS} key
 * @returns {Promise<"copied" | "exists" | "nothing">}
 */
export async function migrate(doc, key) {
  const { name, legacy } = DOCS[key];
  const current = await doc.get(name);
  if (current.version > 0) return "exists";
  const old = await doc.get(legacy);
  if (old.value === null || old.value === undefined) return "nothing";
  try {
    await doc.set(name, old.value, 0);
    return "copied";
  } catch (e) {
    if (e && e.kind === "conflict") return "exists";
    throw e;
  }
}
