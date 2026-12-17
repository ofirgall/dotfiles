// Shared documents carry a schema version `v`. This mod knows version KNOWN_V; a document with a
// higher `v` was written by a newer client and is left alone (agent-model/docs.js canWrite).
import { canWrite } from "./agent-model/docs.js";

export const KNOWN_V = 1;

// A doc (hc-doc.js makeDoc) whose update() skips the write when the stored value has a higher `v`:
// the updater is not called and the stored value is resolved as is. `onRefuse(name, v)` is called
// for each refusal (the caller logs it once). With `knownKeys`, a writer that builds its value afresh
// (instead of spreading the old one) still keeps the top-level fields it does not know.
export function guardDoc(doc, onRefuse, { knownV = KNOWN_V, knownKeys = null } = {}) {
  return {
    ...doc,
    update(name, fn, tries) {
      return doc.update(name, (value) => {
        if (canWrite(value, knownV)) {
          const next = fn(value);
          if (!knownKeys || !value || typeof value !== "object" || Array.isArray(value)) return next;
          const keep = (n) => {
            if (!n || typeof n !== "object" || Array.isArray(n)) return n;
            const out = { ...n };
            for (const k of Object.keys(value)) if (!knownKeys.includes(k) && !(k in out)) out[k] = value[k];
            return out;
          };
          return next instanceof Promise ? next.then(keep) : keep(next);
        }
        onRefuse?.(name, value.v);
        return undefined;
      }, tries);
    },
  };
}
