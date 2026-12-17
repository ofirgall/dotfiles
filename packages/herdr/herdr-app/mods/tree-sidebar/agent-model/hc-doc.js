// herdr-core doc access from a mod. Mods have no doc API, so this speaks the
// JSON-RPC line protocol through `hc connect` (plain mode: one request line in,
// one reply line out, no handshake) and follows changes with `hc events`.
// Dependencies injected: makeDoc({ exec }). Pure otherwise.

const CALL = 'printf "%s\\n" "$1" | hc connect';
// Snapshot line first, then the first event; `kill 0` ends this pipeline only
// (exec children are session leaders). The watchdog stays under the 600 s exec cap.
const FOLLOW =
  '( sleep 540; kill 0 ) & hc events --json --doc "$1" | { IFS= read -r _; IFS= read -r ev; printf "%s\\n" "$ev"; kill 0; }';

/** @param {string} kind @param {string} message @param {any} [extra] */
function fail(kind, message, extra) {
  const e = /** @type {Error & { kind?: string, data?: any }} */ (new Error(message));
  e.kind = kind;
  if (extra) e.data = extra;
  return e;
}

function firstJsonLine(stdout) {
  for (const line of String(stdout || "").split("\n")) {
    const t = line.trim();
    if (t[0] === "{") {
      try {
        return JSON.parse(t);
      } catch (_) {
        return null;
      }
    }
  }
  return null;
}

/**
 * @param {{ exec: (cmd: string, args: string[], opts?: any) => Promise<{ stdout?: string, stderr?: string, code?: number }> }} deps
 */
export function makeDoc({ exec }) {
  let nextId = 1;

  async function call(method, params) {
    const id = nextId++;
    const req = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    let res;
    try {
      res = await exec("sh", ["-c", CALL, "sh", req], { timeout: 5000 });
    } catch (e) {
      throw fail("unavailable", String((e && e.message) || e));
    }
    const msg = firstJsonLine(res && res.stdout);
    if (!msg) throw fail("unavailable", "no reply from hc connect: " + String((res && res.stderr) || "").trim());
    if (msg.error) {
      const data = msg.error.data || {};
      throw fail(data.kind || "internal", msg.error.message || "error", data);
    }
    return msg.result;
  }

  /** `{ value, version }`; value is null and version 0 for a doc never written. */
  async function get(name) {
    const r = await call("doc.get", { name });
    return { value: r && r.value !== undefined ? r.value : null, version: (r && r.version) || 0 };
  }

  /** Compare-and-set. Resolves `{ version }`; rejects with `.kind === "conflict"` on a stale version. A null value deletes. */
  async function set(name, value, version) {
    const r = await call("doc.set", { name, value, version });
    return { version: r.version };
  }

  /**
   * Read, apply `fn(value) -> newValue`, write; retry on conflict. `fn` may return
   * undefined to leave the doc untouched. Resolves the written value.
   */
  async function update(name, fn, tries = 3) {
    let last;
    for (let i = 0; i < tries; i++) {
      const cur = await get(name);
      const next = await fn(cur.value);
      if (next === undefined) return cur.value;
      try {
        await set(name, next, cur.version);
        return next;
      } catch (e) {
        if (e && e.kind === "conflict") {
          last = e;
          continue;
        }
        throw e;
      }
    }
    throw last || fail("conflict", "update gave up after " + tries + " tries");
  }

  /** Resolves `{ version }` on the next change of the doc, or null on timeout/failure. */
  async function follow(name) {
    let res;
    try {
      res = await exec("sh", ["-c", FOLLOW, "sh", name], { timeout: 600000 });
    } catch (_) {
      return null;
    }
    // The exit code is -1 when the watchdog fires: read stdout regardless.
    const ev = firstJsonLine(res && res.stdout);
    const p = ev && ev.params;
    if (!p || p.type !== "doc" || !p.data) return null;
    return { version: p.data.version };
  }

  return { get, set, update, follow };
}
