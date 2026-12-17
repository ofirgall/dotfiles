// Claude background shells (port of fork subagents/shells.rs).
// Claude writes no metadata for background shells, so the only source is the
// session transcript. ShellLog is fed whole lines (the reader never hands
// over a partial line). Pure; times are epoch milliseconds, `now` is passed in.
//
// Transcript shapes understood (checked against Claude Code 2.1.x transcripts):
//  - explicit start: assistant tool_use Bash {run_in_background:true}, then a
//    user tool_result line with toolUseResult.backgroundTaskId
//  - auto-backgrounded start: a plain Bash tool_use (no run_in_background) whose
//    result carries toolUseResult.backgroundTaskId + timedOutAfterMs
//  - Monitor start: tool_use Monitor {description, command}; its result has
//    toolUseResult {taskId, timeoutMs, persistent} (listed with kind "monitor")
//  - end: <task-notification> (queue-operation content, user message, or
//    attachment prompt) with <task-id> and <status> completed|failed|killed|stopped
//    ("stopped" is written when a session is resumed over a live shell)
//  - end by TaskStop: a tool_result whose toolUseResult is {message:
//    "Successfully stopped task: <id> ...", task_id} (no notification follows)
//  - Monitor expiry: a notification with no <status> whose <event> is
//    "[Monitor expired after ...]" (the Monitor is over: done)
//  - other Monitor event notifications carry no <status> and are ignored.

export const DONE_LINGER_MS = 30000;
// Recent non-explicit Bash/Monitor tool_use lines kept raw, so a later
// auto-background result can recover the command without parsing every call.
const RECENT_USES = 64;
const USE_RE = /"type":"tool_use","id":"([^"]+)","name":"(?:Bash|Monitor)"/;

const ENDED = { done: "done", failed: "failed", killed: "killed" };

function parseTime(text) {
  if (typeof text !== "string") return null;
  const t = Date.parse(text);
  return Number.isNaN(t) ? null : t;
}

function tag(body, name) {
  const open = `<${name}>`;
  const s = body.indexOf(open);
  if (s < 0) return null;
  const start = s + open.length;
  const e = body.indexOf(`</${name}>`, start);
  return e < 0 ? null : body.slice(start, e);
}

// Places a notification can appear: a queue-operation `content`, an
// attachment prompt, or a user message string/text block.
function notificationTexts(value) {
  const out = [];
  if (typeof value.content === "string") out.push(value.content);
  const prompt = value.attachment && value.attachment.prompt;
  if (typeof prompt === "string") out.push(prompt);
  const mc = value.message && value.message.content;
  if (typeof mc === "string") out.push(mc);
  else if (Array.isArray(mc)) {
    for (const b of mc) if (b && b.type === "text" && typeof b.text === "string") out.push(b.text);
  }
  return out.filter((t) => t.includes("<task-notification>"));
}

export class ShellLog {
  constructor() {
    this.reset();
  }

  // Forget everything (the file was rewritten).
  reset() {
    this._shells = [];
    this._index = new Map();
    this._pending = new Map(); // tool_use id -> {command, description}
    this._orphans = new Map(); // tool_use id -> {shellId, at}
    this._recent = new Map(); // tool_use id -> raw line (Bash/Monitor, not explicit bg)
  }

  // Shells in start order.
  records() {
    return this._shells.map((s) => ({ ...s }));
  }

  // Consume whole transcript lines. Returns whether any record changed.
  feed(text) {
    return this.feedLines(String(text).split("\n"));
  }

  // The same, from lines already split (no joined copy of a big backlog).
  feedLines(lines) {
    let changed = false;
    for (const line of lines) {
      if (line.length > 0) changed = this._line(line) || changed;
    }
    return changed;
  }

  _line(line) {
    // Request/shape blobs only repeat content already seen in real lines.
    if (line.startsWith('{"type":"api-request-')) return false;
    const bg = line.includes("run_in_background");
    const result = line.includes("backgroundTaskId") || (line.includes('"taskId"') && line.includes('"timeoutMs"'));
    const stopped = line.includes("Successfully stopped task");
    const notification = line.includes("task-notification");
    if (!(bg || result || stopped || notification)) {
      this._remember(line);
      return false;
    }
    let value;
    try {
      value = JSON.parse(line);
    } catch (_) {
      return false;
    }
    if (value === null || typeof value !== "object") return false;
    const at = parseTime(value.timestamp);
    let changed = false;
    if (bg) changed = this._toolUse(value) || changed;
    if (result) changed = this._toolResult(value, at) || changed;
    if (stopped) changed = this._stopped(value, at) || changed;
    if (notification) {
      for (const t of notificationTexts(value)) changed = this._notifications(t, at) || changed;
    }
    return changed;
  }

  _remember(line) {
    if (!line.includes('"tool_use"')) return;
    const m = USE_RE.exec(line);
    if (!m) return;
    this._recent.set(m[1], line);
    if (this._recent.size > RECENT_USES) this._recent.delete(this._recent.keys().next().value);
  }

  // Start info from a tool_use block, or null.
  _startFrom(b) {
    if (!b || b.type !== "tool_use") return null;
    const input = b.input || {};
    if (b.name !== "Bash" && b.name !== "Monitor") return null;
    return {
      command: typeof input.command === "string" ? input.command : "",
      description: typeof input.description === "string" ? input.description : "",
      kind: b.name === "Monitor" ? "monitor" : "shell",
    };
  }

  _recover(toolUseId) {
    const raw = this._recent.get(toolUseId);
    if (raw === undefined) return null;
    this._recent.delete(toolUseId);
    try {
      const blocks = JSON.parse(raw).message.content;
      for (const b of blocks) if (b && b.id === toolUseId) return this._startFrom(b);
    } catch (_) {
      // fall through
    }
    return null;
  }

  _toolUse(value) {
    const blocks = value.message && value.message.content;
    if (!Array.isArray(blocks)) return false;
    let changed = false;
    for (const b of blocks) {
      const start = this._startFrom(b);
      if (!start || typeof b.id !== "string") continue;
      if (start.kind === "shell" && !(b.input && b.input.run_in_background === true)) continue;
      const orphan = this._orphans.get(b.id);
      if (orphan) {
        this._orphans.delete(b.id);
        changed = this._start(orphan.shellId, start, orphan.at) || changed;
      } else {
        this._pending.set(b.id, start);
      }
    }
    return changed;
  }

  _toolResult(value, at) {
    const r = value.toolUseResult;
    if (r === null || typeof r !== "object") return false;
    let shellId = r.backgroundTaskId;
    if (typeof shellId !== "string" && typeof r.taskId === "string" && r.timeoutMs !== undefined) shellId = r.taskId;
    if (typeof shellId !== "string") return false;
    const blocks = value.message && value.message.content;
    if (!Array.isArray(blocks)) return false;
    let changed = false;
    for (const b of blocks) {
      if (!b || b.type !== "tool_result" || typeof b.tool_use_id !== "string") continue;
      let start = this._pending.get(b.tool_use_id);
      if (start) this._pending.delete(b.tool_use_id);
      else start = this._recover(b.tool_use_id);
      if (start) changed = this._start(shellId, start, at) || changed;
      else this._orphans.set(b.tool_use_id, { shellId, at });
    }
    return changed;
  }

  // A TaskStop result: the task ends with no notification.
  _stopped(value, at) {
    const r = value.toolUseResult;
    if (r === null || typeof r !== "object" || typeof r.task_id !== "string") return false;
    if (typeof r.message !== "string" || !r.message.startsWith("Successfully stopped task")) return false;
    return this._end(r.task_id, "killed", at);
  }

  _end(id, status, at) {
    const idx = this._index.get(id.trim());
    if (idx === undefined) return false; // not a background shell (e.g. a subagent)
    const shell = this._shells[idx];
    if (shell.status !== "running") return false; // duplicate end
    shell.status = status;
    shell.endedAt = at;
    return true;
  }

  _start(id, start, at) {
    if (this._index.has(id)) return false;
    const description = start.description.trim() === "" ? start.command.split("\n")[0] : start.description;
    this._index.set(id, this._shells.length);
    this._shells.push({
      id,
      command: start.command,
      description,
      kind: start.kind || "shell",
      startedAt: at,
      endedAt: null,
      status: "running",
    });
    return true;
  }

  _notifications(text, at) {
    let changed = false;
    const open = "<task-notification>";
    let rest = text;
    for (let pos = rest.indexOf(open); pos >= 0; pos = rest.indexOf(open)) {
      rest = rest.slice(pos + open.length);
      const end = rest.indexOf("</task-notification>");
      const body = end < 0 ? rest : rest.slice(0, end);
      const id = tag(body, "task-id");
      if (id === null) continue;
      const status = tag(body, "status");
      let s;
      if (status !== null) {
        const t = status.trim();
        s = t === "failed" ? "failed" : t === "killed" || t === "stopped" ? "killed" : "done";
      } else {
        const event = tag(body, "event");
        if (event === null || !event.trim().startsWith("[Monitor expired")) continue;
        s = "done";
      }
      changed = this._end(id, s, at) || changed;
    }
    return changed;
  }
}

function leftover(observed, startedAt) {
  return observed != null && startedAt != null && startedAt < observed;
}

function sortShells(list) {
  list.sort((a, b) => {
    const x = a.startedAt;
    const y = b.startedAt;
    const c = x === y ? 0 : x === null ? -1 : y === null ? 1 : x - y;
    return c || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  return list;
}

// Linger start of a shell first seen already ended: its real end time, if it
// ended less than the linger ago and was not a leftover of an earlier run.
function recentEnd(rec, observed, now, lingerMs) {
  if (leftover(observed, rec.startedAt) || rec.endedAt == null) return null;
  const age = Math.max(0, now - rec.endedAt);
  return age < lingerMs ? now - age : null;
}

// Fold parsed records into the current list. States: running | done | failed | killed.
export function reconcileShells({
  previous = [],
  records = [],
  parentLive,
  sessionObservedAt = null,
  now,
  lingerMs = DONE_LINGER_MS,
}) {
  if (!parentLive) return [];
  const prev = new Map(previous.map((s) => [s.id, s]));
  const out = [];
  for (const rec of records) {
    const p = prev.get(rec.id);
    let state;
    let doneAt = null;
    if (ENDED[rec.status]) {
      state = rec.status;
      if (p && p.state === "running") doneAt = now;
      else if (p && p.doneAt != null) doneAt = p.doneAt;
      else {
        // Ended at first sight (often within the debounce window).
        doneAt = recentEnd(rec, sessionObservedAt, now, lingerMs);
        if (doneAt === null) continue;
      }
    } else {
      if (leftover(sessionObservedAt, rec.startedAt)) continue;
      state = "running";
    }
    out.push({
      id: rec.id,
      command: rec.command,
      description: rec.description,
      kind: rec.kind || "shell",
      state,
      startedAt: rec.startedAt,
      endedAt: doneAt !== null ? rec.endedAt : null,
      doneAt,
    });
  }
  // Lingering entries whose record vanished (transcript rewritten) stay until pruned.
  const ids = new Set(records.map((r) => r.id));
  for (const p of previous) if (p.doneAt != null && !ids.has(p.id)) out.push({ ...p });
  return sortShells(out);
}

// Session history: every shell, no linger. Adds state "interrupted".
export function reconcileShellHistory({ records = [], parentLive, sessionObservedAt = null }) {
  if (!parentLive) return [];
  const out = records.map((rec) => {
    const ended = ENDED[rec.status] !== undefined;
    const state = ended ? rec.status : leftover(sessionObservedAt, rec.startedAt) ? "interrupted" : "running";
    return {
      id: rec.id,
      command: rec.command,
      description: rec.description,
      kind: rec.kind || "shell",
      state,
      startedAt: rec.startedAt,
      endedAt: ended ? rec.endedAt : null,
      doneAt: null,
    };
  });
  return sortShells(out);
}

// Drop ended entries older than the linger. Returns a new array.
export function pruneDoneShells(list, now, lingerMs = DONE_LINGER_MS) {
  return list.filter((s) => s.doneAt == null || Math.max(0, now - s.doneAt) < lingerMs);
}
