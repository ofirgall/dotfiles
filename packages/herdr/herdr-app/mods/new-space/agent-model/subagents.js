// Claude Code subagent tracking (port of fork subagents/{claude,attribution,mod}.rs).
// Pure: file stat/grep run elsewhere. Times are epoch milliseconds, `now` is passed in.

export const DONE_LINGER_MS = 30000;

const META_PREFIX = "agent-";
const META_SUFFIX = ".meta.json";

// "<dir>/<stem>/subagents" for "<dir>/<stem>.jsonl", else null.
export function subagentDir(transcript) {
  if (typeof transcript !== "string") return null;
  const i = Math.max(transcript.lastIndexOf("/"), transcript.lastIndexOf("\\"));
  const file = transcript.slice(i + 1);
  if (!file.endsWith(".jsonl") || file.length <= ".jsonl".length) return null;
  if (i < 0) return null;
  const dir = transcript.slice(0, i);
  const sep = transcript[i];
  return `${dir}${sep}${file.slice(0, -".jsonl".length)}${sep}subagents`;
}

// Agent id from "agent-<id>.meta.json", else null.
export function metaId(fileName) {
  if (!fileName.startsWith(META_PREFIX) || !fileName.endsWith(META_SUFFIX)) return null;
  if (fileName.length <= META_PREFIX.length + META_SUFFIX.length) return null;
  return fileName.slice(META_PREFIX.length, -META_SUFFIX.length);
}

// Parse one meta.json. Returns null for malformed or truncated text.
// times = { createdAt, startedAt, endedAt } (ms or null).
export function parseMeta(id, text, times) {
  let meta;
  try {
    meta = JSON.parse(text);
  } catch (_) {
    return null;
  }
  if (meta === null || typeof meta !== "object" || Array.isArray(meta)) return null;
  const str = (v) => (v === undefined || v === null ? "" : v);
  const kind = str(meta.agentType);
  const description = str(meta.description);
  if (typeof kind !== "string" || typeof description !== "string") return null;
  const t = meta.toolUseId;
  if (t !== undefined && t !== null && typeof t !== "string") return null;
  const d = meta.spawnDepth;
  if (d !== undefined && d !== null && !(Number.isInteger(d) && d >= 0)) return null;
  const tm = times || {};
  return {
    id,
    kind,
    description,
    toolUseId: t ? t : null,
    // Older formats omit depth for plain subagents; treat as 1.
    spawnDepth: d == null ? 1 : d,
    background: meta.requestShape === "background",
    // A user-stopped agent can keep `finished` unset in current Claude Code.
    finished: meta.finished === true || meta.stoppedByUser === true,
    createdAt: tm.createdAt == null ? null : tm.createdAt,
    startedAt: tm.startedAt == null ? null : tm.startedAt,
    endedAt: tm.endedAt == null ? null : tm.endedAt,
  };
}

// Start/end per design D9. Start is the transcript's birth time (fallback meta
// birth); Claude rewrites the meta on finish so its birth is not a start time.
// End is the meta mtime when finished, else the transcript mtime (last
// activity), else the meta mtime. Stats are {birth, mtime} in ms or undefined.
export function recordTimes(metaStat, transcriptStat, finished) {
  const birth = (s) => (s ? s.birth : null);
  const mtime = (s) => (s ? s.mtime : null);
  const startedAt = birth(transcriptStat) ?? birth(metaStat);
  const endedAt = finished ? mtime(metaStat) : (mtime(transcriptStat) ?? mtime(metaStat));
  return { createdAt: birth(metaStat), startedAt, endedAt };
}

// Command that stats every meta and transcript in the subagents dir.
// Output parsed by parseStat. Null on unsupported platforms.
export function statCommand(platform, dir) {
  // os.platform() in a mod is Rust's consts::OS: "macos", "linux", "windows".
  const fmt = platform === "darwin" || platform === "macos" ? "-f '%B %m %N'" : platform === "linux" ? "-c '%W %Y %n'" : null;
  if (fmt === null) return null;
  const script = `cd "$1" 2>/dev/null && stat ${fmt} agent-*.meta.json agent-*.jsonl 2>/dev/null; exit 0`;
  return ["sh", ["-c", script, "sh", dir]];
}

// "<birth secs> <mtime secs> <name>" lines -> Map<fileName, {birth, mtime}> in ms.
// A birth time of 0 (or -1) means unknown, so mtime stands in.
export function parseStat(stdout) {
  const out = new Map();
  for (const line of String(stdout).split("\n")) {
    const m = /^\s*(-?\d+)\s+(-?\d+)\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    const mtime = Number(m[2]) * 1000;
    const b = Number(m[1]);
    const name = m[3].slice(m[3].lastIndexOf("/") + 1);
    out.set(name, { birth: b > 0 ? b * 1000 : mtime, mtime });
  }
  return out;
}

// Whether a record's parent must be looked up in sibling transcripts.
export function needsAttribution(rec) {
  return rec.toolUseId != null && rec.spawnDepth > 1;
}

// ["sh", args] running grep over sibling transcripts for the tool-use ids of
// nested records, or null when none need attribution.
export function grepArgs(records, dir) {
  const ids = [...new Set(records.filter(needsAttribution).map((r) => r.toolUseId))];
  if (ids.length === 0) return null;
  const args = ["-c", 'cd "$1" 2>/dev/null || exit 0; shift; grep -oHF "$@" -- agent-*.jsonl 2>/dev/null; exit 0', "sh", dir];
  for (const id of ids) args.push("-e", id);
  return ["sh", args];
}

// grep -oH output ("agent-<id>.jsonl:<match>") -> Map<id, parentId|null> for
// every record. A record's own file never counts; the lowest sibling id wins
// (deterministic). Nested records with no hit map to null (attach to the root).
export function parentsFromGrep(stdout, records) {
  const files = new Map(); // toolUseId -> Set<sibling id>
  for (const line of String(stdout).split("\n")) {
    const i = line.indexOf(":");
    if (i < 0) continue;
    const name = line.slice(0, i);
    const m = /^(?:.*\/)?agent-(.+)\.jsonl$/.exec(name);
    if (!m) continue;
    const needle = line.slice(i + 1).trim();
    if (!files.has(needle)) files.set(needle, new Set());
    files.get(needle).add(m[1]);
  }
  const out = new Map();
  for (const rec of records) {
    let parent = null;
    if (needsAttribution(rec)) {
      const hits = [...(files.get(rec.toolUseId) || [])].filter((id) => id !== rec.id).sort();
      if (hits.length) parent = hits[0];
    }
    out.set(rec.id, parent);
  }
  return out;
}

const cmpNullFirst = (a, b) => (a === b ? 0 : a === null ? -1 : b === null ? 1 : a - b);

function sortEntries(entries) {
  entries.sort((a, b) => cmpNullFirst(a[0], b[0]) || (a[1].id < b[1].id ? -1 : a[1].id > b[1].id ? 1 : 0));
  return entries.map((e) => e[1]);
}

// Keep a parent only when present in the list; break cycles.
function resolveParents(list, parents) {
  const ids = new Set(list.map((s) => s.id));
  const resolved = new Map();
  for (const s of list) {
    const p = parents && parents.get ? parents.get(s.id) : null;
    if (p && p !== s.id && ids.has(p)) resolved.set(s.id, p);
  }
  for (const s of list) {
    let cur = resolved.get(s.id);
    let steps = 0;
    let cyclic = false;
    while (cur !== undefined) {
      if (cur === s.id || steps > resolved.size) {
        cyclic = true;
        break;
      }
      steps += 1;
      cur = resolved.get(cur);
    }
    s.parent = cyclic ? null : (resolved.get(s.id) ?? null);
  }
}

function leftover(observed, createdAt) {
  return observed != null && createdAt != null && createdAt < observed;
}

function fromRecord(rec, state, endedAt, doneAt) {
  return {
    id: rec.id,
    kind: rec.kind,
    description: rec.description,
    parent: null,
    background: rec.background,
    state,
    doneAt,
    startedAt: rec.startedAt,
    endedAt,
  };
}

// Fold scanned records into the displayed list (design D3). Ordered by record
// createdAt (unknown first, including lingering done entries whose record
// vanished), then id. States: running | done.
export function reconcile({ previous = [], records = [], parentLive, sessionObservedAt = null, parents, now }) {
  if (!parentLive) return [];
  const prev = new Map(previous.map((s) => [s.id, s]));
  const entries = [];
  const seen = new Set();
  for (const rec of records) {
    if (seen.has(rec.id)) continue; // duplicate id; first wins
    seen.add(rec.id);
    const p = prev.get(rec.id);
    if (rec.finished) {
      const endedAt = rec.endedAt ?? (p ? p.endedAt : null);
      if (p && p.state === "running") entries.push([rec.createdAt, fromRecord(rec, "done", endedAt, now)]);
      else if (p && p.state === "done") entries.push([rec.createdAt, fromRecord(rec, "done", endedAt, p.doneAt)]);
      // Finished at first sight: never listed.
    } else {
      if (leftover(sessionObservedAt, rec.createdAt)) continue;
      entries.push([rec.createdAt, fromRecord(rec, "running", null, null)]);
    }
  }
  // Lingering done entries whose record vanished stay until pruned.
  for (const p of previous) {
    if (!seen.has(p.id) && p.state === "done") {
      seen.add(p.id);
      entries.push([null, { ...p }]);
    }
  }
  const list = sortEntries(entries);
  resolveParents(list, parents);
  return list;
}

// Session history (design D8): every parseable record, no previous state, no
// linger. States: running | finished | interrupted.
export function reconcileHistory({ records = [], parentLive, sessionObservedAt = null, parents }) {
  if (!parentLive) return [];
  const seen = new Set();
  const entries = [];
  for (const rec of records) {
    if (seen.has(rec.id)) continue;
    seen.add(rec.id);
    const state = rec.finished
      ? "finished"
      : leftover(sessionObservedAt, rec.createdAt)
        ? "interrupted"
        : "running";
    entries.push([rec.createdAt, fromRecord(rec, state, state === "running" ? null : rec.endedAt, null)]);
  }
  const list = sortEntries(entries);
  resolveParents(list, parents);
  return list;
}

// Drop done entries older than the linger. Returns a new array.
export function pruneDone(list, now, lingerMs = DONE_LINGER_MS) {
  return list.filter((s) => s.state !== "done" || s.doneAt == null || Math.max(0, now - s.doneAt) < lingerMs);
}

export { reconcileHistory as history, pruneDone as prune };
