// Per-terminal subagent and background-shell tracking for Claude transcripts.
// Impure, dependencies injected (see makeActivity). Not imported outside this mod
// except by main.js, which passes the real watchFolder/exec/fs/os.platform().

import * as claudeDefault from "./agent-model/subagents.js";
import * as shellsDefault from "./agent-model/shells.js";
import * as timingDefault from "./agent-model/timing.js";
import { makeReader, birthCommand, parseBirth } from "./agent-model/reader.js";

const DEFAULT_DEBOUNCE_MS = 250;

function dirnameOf(p) {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return i <= 0 ? null : p.slice(0, i);
}

function joinPath(dir, name) {
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return dir + sep + name;
}

function cancelWatch(w) {
  try {
    if (w.handle && typeof w.handle.cancel === "function") w.handle.cancel();
  } catch (_) {}
}

function isLocal(address) {
  return typeof address === "string" && address.length > 0 && !address.includes("/");
}

/**
 * makeActivity({ watchFolder, exec, readdir, readFile, now, sleep, platform, cfg,
 *                claude?, shells?, timing?, onNotice? })
 *  - sleep(ms) -> Promise (the debounce; main.js backs it with cx.timer)
 *  - now() -> epoch ms
 *  - cfg: { transcript_debounce_ms, transcript_chunk_bytes, subagent_linger_ms, subagent_max_depth }
 * Returns { sync, waitForChange, snapshot, close }.
 */
export function makeActivity(deps) {
  const { watchFolder, exec, readdir, readFile, now, sleep, platform } = deps;
  const claude = deps.claude || claudeDefault;
  const shells = deps.shells || shellsDefault;
  const timing = deps.timing || timingDefault;
  const cfg = deps.cfg || {};
  const debounceMs = cfg.transcript_debounce_ms ?? DEFAULT_DEBOUNCE_MS;
  const lingerMs = cfg.subagent_linger_ms ?? 30000;
  const maxDepth = cfg.subagent_max_depth ?? 6;
  const reader = makeReader({
    exec,
    readFile,
    platform,
    chunkBytes: cfg.transcript_chunk_bytes,
    onNotice: deps.onNotice,
  });

  const tracked = new Map(); // address -> entry
  const watches = new Map(); // dir -> { handle, armed }
  const waiters = [];
  let running = false; // a debounce/refresh cycle is scheduled
  let closed = false;

  function newEntry(t) {
    return {
      address: t.address,
      transcript: t.transcript,
      startedAt: t.startedAt == null ? null : t.startedAt,
      givenStart: t.startedAt == null ? null : t.startedAt,
      birthTried: false,
      dir: dirnameOf(t.transcript),
      readState: { offset: 0, size: 0 },
      log: new shells.ShellLog(),
      records: [],
      parents: new Map(),
      current: [],
      history: [],
      shellsCur: [],
      shellsHist: [],
      stale: true,
    };
  }

  function wake() {
    const all = waiters.splice(0);
    for (const w of all) w();
  }

  function armWatch(dir) {
    const w = watches.get(dir);
    if (!w || w.armed || closed) return;
    w.armed = true;
    let handle;
    try {
      handle = watchFolder(dir);
    } catch (_) {
      w.armed = false;
      return;
    }
    w.handle = handle;
    handle.then(
      (paths) => {
        w.armed = false;
        if (closed || watches.get(dir) !== w) return;
        // [] means cancelled/reclaimed: re-arm without work if still wanted.
        if (paths && paths.length > 0) markDir(dir);
        armWatch(dir);
      },
      () => {
        // Rejected (limit reached): sync() will try again.
        w.armed = false;
      },
    );
  }

  function markDir(dir) {
    for (const e of tracked.values()) if (e.dir === dir) e.stale = true;
    schedule();
  }

  function schedule() {
    if (running || closed) return;
    running = true;
    (async () => {
      try {
        await sleep(debounceMs);
        await refreshStale();
      } finally {
        running = false;
      }
      // Events that landed during the refresh need another pass.
      if ([...tracked.values()].some((e) => e.stale)) schedule();
      wake();
    })();
  }

  async function refreshStale() {
    for (const e of [...tracked.values()]) {
      if (!e.stale) continue;
      e.stale = false;
      try {
        await refresh(e);
      } catch (_) {
        // A failed read leaves the previous snapshot; the next event retries.
      }
    }
  }

  // The resume cutoff when the hook gave none: the transcript's birth time.
  async function fillStart(e) {
    if (e.startedAt != null || e.birthTried) return;
    e.birthTried = true;
    const cmd = birthCommand(platform, e.transcript);
    if (!cmd) return;
    try {
      const res = await exec(cmd[0], cmd[1], { timeout: 5000 });
      e.startedAt = parseBirth(res && res.stdout);
    } catch (_) {}
  }

  async function refresh(e) {
    await fillStart(e);
    const t = now();
    // Background shells: incremental transcript tail.
    // Streamed chunk by chunk into the log (see makeReader): never the whole backlog at once.
    const r = await reader.read(e.transcript, e.readState, {
      reset: () => {
        e.log.reset();
        e.shellsCur = [];
      },
      lines: (lines) => e.log.feedLines(lines),
    });
    e.readState = r.state;
    const shellRecords = e.log.records();
    e.shellsCur = shells.pruneDoneShells(
      shells.reconcileShells({
        previous: e.shellsCur,
        records: shellRecords,
        parentLive: true,
        sessionObservedAt: e.startedAt,
        now: t,
        lingerMs,
      }),
      t,
      lingerMs,
    );
    e.shellsHist = shells.reconcileShellHistory({ records: shellRecords, parentLive: true, sessionObservedAt: e.startedAt });

    // Subagents: metas + stats + attribution.
    const sdir = claude.subagentDir(e.transcript);
    let records = [];
    let parents = new Map();
    if (sdir) {
      let names = [];
      try {
        names = await readdir(sdir);
      } catch (_) {
        names = [];
      }
      const ids = names.map((n) => claude.metaId(n)).filter((id) => id !== null);
      if (ids.length > 0) {
        const stats = await statDir(sdir);
        for (const id of ids) {
          let text;
          try {
            text = await readFile(joinPath(sdir, "agent-" + id + ".meta.json"), "utf8");
          } catch (_) {
            continue;
          }
          const base = claude.parseMeta(id, text, null);
          if (!base) continue; // malformed or half-written: next event retries
          const times = claude.recordTimes(
            stats.get("agent-" + id + ".meta.json"),
            stats.get("agent-" + id + ".jsonl"),
            base.finished,
          );
          records.push({ ...base, ...times });
        }
        parents = await attribute(sdir, records);
      }
    }
    e.records = records;
    e.parents = parents;
    e.current = claude.prune(
      claude.reconcile({
        previous: e.current,
        records,
        parentLive: true,
        sessionObservedAt: e.startedAt,
        parents,
        now: t,
      }),
      t,
      lingerMs,
    );
    e.history = claude.history({ records, parentLive: true, sessionObservedAt: e.startedAt, parents });
  }

  async function statDir(sdir) {
    const cmd = claude.statCommand(platform, sdir);
    if (!cmd) return new Map();
    try {
      const res = await exec(cmd[0], cmd[1], { timeout: 10000 });
      return claude.parseStat(res.stdout);
    } catch (_) {
      return new Map();
    }
  }

  async function attribute(sdir, records) {
    const g = claude.grepArgs(records, sdir);
    if (!g) return claude.parentsFromGrep("", records);
    try {
      const res = await exec(g[0], g[1], { timeout: 10000 });
      return claude.parentsFromGrep(res.stdout, records);
    } catch (_) {
      return claude.parentsFromGrep("", records);
    }
  }

  function subRows(list, nowMs) {
    const byParent = new Map();
    const ids = new Set(list.map((s) => s.id));
    for (const s of list) {
      const p = s.parent && ids.has(s.parent) && s.parent !== s.id ? s.parent : null;
      if (!byParent.has(p)) byParent.set(p, []);
      byParent.get(p).push(s);
    }
    const out = [];
    const seen = new Set();
    const walk = (parent, depth) => {
      for (const s of byParent.get(parent) || []) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        out.push({
          id: s.id,
          depth: Math.min(depth, Math.max(0, maxDepth - 1)),
          kind: s.kind,
          description: s.description,
          state: s.state,
          timing: timing.rowTiming(s.state, s.startedAt, s.endedAt, nowMs),
        });
        walk(s.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }

  function shellRows(list, nowMs) {
    return list.map((s) => ({
      id: s.id,
      kind: s.kind || "shell",
      command: s.command,
      description: s.description || "",
      state: s.state,
      timing: timing.rowTiming(s.state, s.startedAt, s.endedAt, nowMs),
    }));
  }

  return {
    /** Start/stop tracking. trackedAgents: [{ address, transcript, startedAt }]. Remote (`/`) addresses are skipped. */
    sync(trackedAgents) {
      if (closed) return;
      const want = new Map();
      for (const t of trackedAgents || []) {
        if (!isLocal(t.address) || typeof t.transcript !== "string" || !dirnameOf(t.transcript)) continue;
        want.set(t.address, t);
      }
      for (const [address, e] of [...tracked]) {
        const t = want.get(address);
        // A new transcript or a new session start (resume, clear) is a new run: start over.
        if (!t || t.transcript !== e.transcript || (t.startedAt ?? null) !== e.givenStart) tracked.delete(address);
      }
      let added = false;
      for (const [address, t] of want) {
        if (tracked.has(address)) continue;
        tracked.set(address, newEntry(t));
        added = true;
      }
      const dirs = new Set([...tracked.values()].map((e) => e.dir));
      for (const [dir, w] of [...watches]) {
        if (!dirs.has(dir)) {
          watches.delete(dir);
          cancelWatch(w);
        }
      }
      for (const dir of dirs) {
        if (!watches.has(dir)) watches.set(dir, { handle: null, armed: false });
        armWatch(dir); // no-op while armed; retries after a rejected watch
      }
      if (added) schedule();
    },

    /** Resolves after the next refresh cycle that handled a change. */
    waitForChange() {
      if (closed) return new Promise(() => {});
      return new Promise((resolve) => waiters.push(resolve));
    },

    snapshot(address) {
      const e = tracked.get(address);
      if (!e) return { current: [], history: [], shells: [], historyShells: [], hasRunning: false };
      const t = now();
      e.current = claude.prune(e.current, t, lingerMs);
      e.shellsCur = shells.pruneDoneShells(e.shellsCur, t, lingerMs);
      const current = subRows(e.current, t);
      const sh = shellRows(e.shellsCur, t);
      return {
        current,
        history: subRows(e.history, t).concat([]),
        shells: sh,
        historyShells: shellRows(e.shellsHist, t),
        hasRunning: current.some((r) => r.state === "running") || sh.some((r) => r.state === "running"),
      };
    },

    close() {
      closed = true;
      for (const w of watches.values()) cancelWatch(w);
      watches.clear();
      tracked.clear();
      wake();
    },
  };
}
