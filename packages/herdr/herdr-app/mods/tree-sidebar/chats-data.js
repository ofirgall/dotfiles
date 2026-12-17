// Chats mode's inputs, per machine: fr's recent sessions, the fork lineage and the
// `herdr.conversations` document, fetched while the view is shown (at most one fr refresh per machine
// a minute) and kept for an offline machine. The host world comes in through `exec`, `tools` and
// `store`; nothing here touches gpui.

import { refreshArgs, recentArgs, searchArgs, parseSessions, turns, RECENT_DAYS } from "./agent-model/fr.js";
import { parseForks } from "./agent-model/lineage.js";
import { makeDoc } from "./agent-model/hc-doc.js";
import { DOCS } from "./agent-model/docs.js";
import { writable } from "./agent-model/conversations-doc.js";
import { guardDoc } from "./doc-guard.js";
import { onOf } from "./chats-model.js";

/** One fr refresh per machine per this long. */
export const REFRESH_MS = 60000;
/** The widest "Show more" goes back. */
export const MAX_DAYS = 365;
const DOC = DOCS.conversations.name;
const FORKS = 'cat "${XDG_STATE_HOME:-$HOME/.local/state}/herdr-app/claude-forks.tsv" 2>/dev/null';
const cacheKey = (name) => `chats.cache.${name}`;
/** The preview of a closed chat shows at most this many characters of its prompt and its reply. */
export const PREVIEW_CHARS = 400;

/** The last user turn and the last agent turn of fr's snippet (`fr.turns`): { prompt, reply }, each trimmed, or null. */
export function previewOf(snippet, max = PREVIEW_CHARS) {
  const list = turns(snippet);
  const last = (role) => {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].role === role && list[i].text.trim()) return list[i].text.trim().slice(0, max);
    return null;
  };
  return { prompt: last("user"), reply: last("agent") };
}

/**
 * deps: exec (the app's), tools (makeTools: `get("fr", on)`), store { get(key), set(key, value) } (localStorage-like,
 * JSON in and out), now() -> ms, warn(msg).
 */
export function makeChats({ exec, tools, store, now = () => Date.now(), warn = () => {} }) {
  const machines = new Map(); // name -> { sessions, lineage, doc, version, at (last good fetch, ms), tried (last try), busy, days, error }
  let days = RECENT_DAYS;

  const entry = (name) => {
    let e = machines.get(name);
    if (!e) {
      const cached = store.get(cacheKey(name));
      e = { sessions: cached?.sessions ?? [], lineage: cached?.lineage ?? [], doc: cached?.doc ?? null, version: 0, at: 0, tried: 0, busy: false, days: 0, error: null, cached: Boolean(cached) };
      machines.set(name, e);
    }
    return e;
  };
  const docOf = (name) => {
    const on = onOf(name);
    const scoped = makeDoc({ exec: (cmd, args, opts) => exec(cmd, args, on ? { ...opts, on } : opts) });
    return guardDoc(scoped, (n, v) => warn(`${n} on ${name} has v ${v}, newer than this tree-sidebar knows: not writing it`));
  };

  async function fr(name, args, opts) {
    const on = onOf(name) ?? undefined;
    const found = await tools.get("fr", on);
    if (found.state !== "available") throw new Error(found.hint ?? "fr is not available.");
    const r = await exec(found.path, args, { ...opts, ...(on ? { on } : {}) });
    if (r.code === 127) tools.invalidate("fr", on);
    return r;
  }

  const previews = new Map(); // `${machine}\0${id}` -> { prompt, reply } (fetched), or a Promise while it is on its way
  const api = {
    /** The cached preview of session `id` on `name` ({ prompt, reply }), or null until `loadPreview` has fetched it. */
    preview(name, id) {
      const p = previews.get(`${name}\0${id}`);
      return p && !(p instanceof Promise) ? p : null;
    },

    /**
     * Fetches the preview of a closed chat once (fr's session preview, the phone's source: `fr --snippet "id:<id>"` on
     * that machine through `exec({on})`); resolves true when a new one is cached (redraw). A failure caches nothing.
     */
    async loadPreview(name, id) {
      const key = `${name}\0${id}`;
      if (previews.has(key)) return false;
      const run = (async () => {
        const r = await fr(name, searchArgs(`id:${id}`, { limit: 1, snippet: true }), { timeout: 20000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || `fr exited ${r.code}`).trim().split("\n").pop());
        const found = parseSessions(r.stdout).find((s) => String(s.id) === String(id));
        return previewOf(found?.snippet);
      })();
      previews.set(key, run);
      try { previews.set(key, await run); return true; }
      catch (err) { previews.delete(key); warn(`preview of ${id} on ${name}: ${err?.message ?? err}`); return false; }
    },

    get days() { return days; },
    /** Goes further back for "Show more": doubles the window (at most a year); the next refresh fetches it. */
    widen() {
      if (days >= MAX_DAYS) return false;
      days = Math.min(MAX_DAYS, days * 2);
      return true;
    },

    /** What build() takes of machine `name`: { sessions, lineage, doc } (the last good fetch, or the cache). */
    inputs(name) {
      const e = entry(name);
      return { sessions: e.sessions, lineage: e.lineage, doc: e.doc, loaded: e.at > 0 || e.cached };
    },

    /** Whether the last try for `name` failed (its data is the last one received). */
    failed: (name) => Boolean(entry(name).error),

    /** Whether a refresh of `name` is due (not within REFRESH_MS of the last try, the window as wide as asked). */
    due(name) {
      const e = entry(name);
      return !e.busy && (now() - e.tried >= REFRESH_MS || e.days < days);
    },

    /**
     * Fetches machine `name`: an fr refresh, the recent sessions, the lineage and the document. Resolves true when
     * anything changed (redraw). A failure keeps what was there and sets `failed(name)`; `force` ignores the minute.
     */
    async refresh(name, { force = false } = {}) {
      const e = entry(name);
      if (e.busy || (!force && !api.due(name))) return false;
      e.busy = true;
      e.tried = now();
      const wanted = days;
      try {
        // The refresh scans for new sessions (a minute apart at most); the list is then served from the index.
        await fr(name, refreshArgs(), { timeout: 60000 }).catch(() => null);
        const r = await fr(name, recentArgs(wanted), { timeout: 20000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || `fr exited ${r.code}`).trim().split("\n").pop());
        const sessions = parseSessions(r.stdout);
        const forks = await exec("sh", ["-c", FORKS], { timeout: 5000, ...(onOf(name) ? { on: onOf(name) } : {}) }).catch(() => null);
        const lineage = forks?.stdout ? parseForks(forks.stdout) : [];
        const got = await docOf(name).get(DOC);
        const next = { sessions, lineage, doc: got.value };
        const changed = JSON.stringify([e.sessions, e.lineage, e.doc]) !== JSON.stringify([next.sessions, next.lineage, next.doc]) || e.error !== null;
        Object.assign(e, next, { version: got.version, at: now(), days: wanted, error: null, cached: true });
        store.set(cacheKey(name), { sessions: e.sessions, lineage: e.lineage, doc: e.doc });
        return changed;
      } catch (err) {
        e.error = String(err?.message ?? err);
        warn(`chats on ${name}: ${e.error}`);
        return true;
      } finally {
        e.busy = false;
      }
    },

    /** Reads only the document (after a change someone made); true when it changed. */
    async refreshDoc(name) {
      const e = entry(name);
      try {
        const got = await docOf(name).get(DOC);
        if (got.version === e.version && e.doc) return false;
        e.doc = got.value;
        e.version = got.version;
        store.set(cacheKey(name), { sessions: e.sessions, lineage: e.lineage, doc: e.doc });
        return true;
      } catch (err) {
        warn(`${DOC} on ${name}: ${err?.message ?? err}`);
        return false;
      }
    },

    /** Resolves on the next change of machine `name`'s document (or a timeout/failure: null). */
    follow: (name) => docOf(name).follow(DOC),

    /**
     * A write of machine `name`'s document: `fn(value) -> value | undefined` through compare-and-set (3 tries),
     * refused (rejects) when the document's `v` is newer than this client knows. The local copy follows at once.
     */
    async update(name, fn) {
      const e = entry(name);
      const next = await docOf(name).update(DOC, (v) => {
        if (!writable(v)) throw new Error("the conversations document is newer than this Herdr understands: update Herdr");
        return fn(v);
      });
      e.doc = next;
      store.set(cacheKey(name), { sessions: e.sessions, lineage: e.lineage, doc: e.doc });
      return next;
    },

    /** Drops what is held for machines that are gone. */
    forget(keep) {
      for (const k of [...machines.keys()]) if (!keep.includes(k)) machines.delete(k);
    },
  };
  return api;
}
