import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DONE_LINGER_MS, ShellLog, pruneDoneShells, reconcileShellHistory, reconcileShells } from "../shells.js";

const T0 = "2026-11-26T12:00:00.000Z";
const T1 = "2026-11-26T12:01:00.000Z";
const ms = (s) => Date.parse(s);

const useLine = (id, command, description) => {
  const input = { command, run_in_background: true };
  if (description !== undefined) input.description = description;
  return JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input }] } });
};
const resultLine = (id, shellId, ts) =>
  JSON.stringify({ type: "user", timestamp: ts, message: { content: [{ type: "tool_result", tool_use_id: id }] },
    toolUseResult: { backgroundTaskId: shellId } });
const noteText = (id, status) =>
  `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>toolu_x</tool-use-id>\n<output-file>/x</output-file>\n<status>${status}</status>\n<summary>s</summary>\n</task-notification>`;
const queueLine = (id, status, ts) =>
  JSON.stringify({ type: "queue-operation", operation: "enqueue", timestamp: ts, content: noteText(id, status) });
const feed = (log, lines) => lines.forEach((l) => log.feed(l + "\n"));
const started = (log, id) =>
  feed(log, [useLine(`toolu_${id}`, "sleep 9\necho", "wait"), resultLine(`toolu_${id}`, id, T0)]);

describe("ShellLog", () => {
  test("fixture session", () => {
    const log = new ShellLog();
    expect(log.feed(readFileSync(new URL("./fixtures/claude/shell-session.jsonl", import.meta.url), "utf8"))).toBe(true);
    const r = log.records();
    expect(r.map((s) => [s.id, s.status, s.description])).toEqual([
      ["b1", "failed", "npm run dev"], ["b2", "running", "list"],
    ]);
    expect(r[0].endedAt).toBe(ms("2026-11-26T12:02:00.000Z"));
  });
  test("start and description fallback", () => {
    const log = new ShellLog();
    feed(log, [useLine("t1", "npm run dev\n--port 1"), resultLine("t1", "b1", T0),
      useLine("t2", "ls", "list"), resultLine("t2", "b2", T1)]);
    const r = log.records();
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ id: "b1", description: "npm run dev", command: "npm run dev\n--port 1", status: "running", endedAt: null });
    expect(r[0].startedAt).not.toBeNull();
    expect(r[1].description).toBe("list");
    expect(r[1].startedAt).toBeGreaterThan(r[0].startedAt);
  });
  test("statuses and unknown status", () => {
    for (const [status, want] of [["completed", "done"], ["failed", "failed"], ["killed", "killed"], ["weird", "done"]]) {
      const log = new ShellLog();
      started(log, "b1");
      feed(log, [queueLine("b1", status, T1)]);
      expect(log.records()[0].status).toBe(want);
      expect(log.records()[0].endedAt).not.toBeNull();
    }
  });
  test("subagent notification ignored, duplicates idempotent", () => {
    const log = new ShellLog();
    started(log, "b1");
    feed(log, [queueLine("a14b14f700c724a0c", "completed", T1)]);
    expect(log.records()[0].status).toBe("running");
    expect(log.records()).toHaveLength(1);
    const attachment = JSON.stringify({ type: "attachment", timestamp: "2026-11-26T12:09:00Z",
      attachment: { type: "queued_command", prompt: noteText("b1", "failed") } });
    feed(log, [queueLine("b1", "completed", T1), attachment]);
    expect(log.records()[0].status).toBe("done");
    expect(log.records()[0].endedAt).toBe(ms(T1));
  });
  test("user message string and text block notifications", () => {
    const log = new ShellLog();
    started(log, "b1");
    started(log, "b2");
    feed(log, [
      JSON.stringify({ type: "user", timestamp: T1, message: { content: noteText("b1", "completed") } }),
      JSON.stringify({ type: "user", timestamp: T1, message: { content: [{ type: "text", text: noteText("b2", "killed") }] } }),
    ]);
    expect(log.records().map((r) => r.status)).toEqual(["done", "killed"]);
  });
  test("TaskStop result ends the shell as killed", () => {
    const log = new ShellLog();
    started(log, "b1");
    const stop = (id) => JSON.stringify({ type: "user", timestamp: T1,
      message: { content: [{ type: "tool_result", tool_use_id: "toolu_stop", content: `{"message":"Successfully stopped task: ${id} (sleep 9)"}` }] },
      toolUseResult: { message: `Successfully stopped task: ${id} (sleep 9)`, task_id: id, task_type: "local_bash", command: "sleep 9" } });
    feed(log, [stop("ghost"), stop("b1")]);
    expect(log.records()).toHaveLength(1);
    expect(log.records()[0]).toMatchObject({ status: "killed", endedAt: ms(T1) });
  });
  test("Monitor expiry event ends it as done, other events do not", () => {
    const log = new ShellLog();
    started(log, "b1");
    const event = (text) => JSON.stringify({ type: "queue-operation", operation: "enqueue", timestamp: T1,
      content: `<task-notification>\n<task-id>b1</task-id>\n<summary>Monitor event: "w"</summary>\n<event>${text}</event>\n</task-notification>` });
    feed(log, [event("[1200s] register=1000")]);
    expect(log.records()[0].status).toBe("running");
    feed(log, [event("[Monitor expired after 30m with 7 events delivered. Re-arm it if you still need the watch.]")]);
    expect(log.records()[0]).toMatchObject({ status: "done", endedAt: ms(T1) });
  });
  test("notification for never-started shell is ignored", () => {
    const log = new ShellLog();
    feed(log, [queueLine("ghost", "completed", T1)]);
    expect(log.records()).toEqual([]);
    started(log, "ghost");
    expect(log.records()[0].status).toBe("running");
  });
  test("result before tool_use ordering", () => {
    const log = new ShellLog();
    feed(log, [resultLine("t1", "b1", T0), useLine("t1", "make")]);
    expect(log.records()).toHaveLength(1);
    expect(log.records()[0].description).toBe("make");
    expect(log.records()[0].startedAt).not.toBeNull();
  });
  test("non-background Bash is not a shell", () => {
    const log = new ShellLog();
    const fg = JSON.stringify({ message: { content: [{ type: "tool_use", id: "t", name: "Bash", input: { command: "ls", run_in_background: false } }] } });
    feed(log, [fg, resultLine("t", "x", T0)]);
    expect(log.records()).toEqual([]);
  });
  test("prefilter skips and garbage is tolerated", () => {
    const log = new ShellLog();
    expect(log.feed('{"type":"user","message":"hello"}\nnot json run_in_background\n\n')).toBe(false);
    expect(log.records()).toEqual([]);
  });
  test("reset forgets everything", () => {
    const log = new ShellLog();
    started(log, "b1");
    log.reset();
    expect(log.records()).toEqual([]);
    started(log, "b1");
    expect(log.records()).toHaveLength(1);
  });
});

const rec = (id, status, start) => ({
  id, command: `cmd ${id}`, description: `desc ${id}`, startedAt: start * 1000,
  endedAt: status !== "running" ? (start + 5) * 1000 : null, status,
});
const base = { parentLive: true, sessionObservedAt: 50000 };
const WALL = 10_000_000;

describe("reconcile shells", () => {
  test("recently ended at first sight lingers from its end", () => {
    const records = [rec("a", "failed", 100)];
    const now = 115000;
    let list = reconcileShells({ ...base, records, now });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ state: "failed", doneAt: 105000 });
    expect(pruneDoneShells(list, now + 19000)).toHaveLength(1);
    expect(pruneDoneShells(list, now + 20000)).toHaveLength(0);
    expect(reconcileShells({ ...base, records, now: 140000 })).toEqual([]);
    expect(reconcileShells({ ...base, records, now, sessionObservedAt: 101000 })).toEqual([]);
  });
  test("running then linger then prune", () => {
    const live = reconcileShells({ ...base, records: [rec("a", "running", 100)], now: WALL });
    expect(live[0].state).toBe("running");
    const t1 = WALL + 1000;
    const ended = reconcileShells({ ...base, previous: live, records: [rec("a", "failed", 100)], now: t1 });
    expect(ended[0]).toMatchObject({ state: "failed", doneAt: t1 });
    expect(ended[0].endedAt).not.toBeNull();
    const again = reconcileShells({ ...base, previous: ended, records: [rec("a", "failed", 100)], now: t1 + 10000 });
    expect(again).toEqual(ended);
    expect(pruneDoneShells(ended, t1 + 29000, DONE_LINGER_MS)).toHaveLength(1);
    expect(pruneDoneShells(ended, t1 + 30000, DONE_LINGER_MS)).toEqual([]);
  });
  test("ended at first sight is not current but in history", () => {
    const records = [rec("a", "done", 100)];
    expect(reconcileShells({ ...base, records, now: WALL })).toEqual([]);
    const hist = reconcileShellHistory({ ...base, records });
    expect(hist).toHaveLength(1);
    expect(hist[0].state).toBe("done");
    expect(hist[0].doneAt).toBeNull();
    expect(hist[0].endedAt).not.toBeNull();
  });
  test("resume leftover is interrupted in history only", () => {
    const records = [rec("old", "running", 10), rec("new", "running", 100)];
    expect(reconcileShells({ ...base, records, now: WALL }).map((s) => s.id)).toEqual(["new"]);
    const hist = reconcileShellHistory({ ...base, records });
    expect(hist[0].state).toBe("interrupted");
    expect(hist[0].endedAt).toBeNull();
    expect(hist[1].state).toBe("running");
    expect(reconcileShells({ parentLive: true, records, now: WALL })).toHaveLength(2);
  });
  test("lingering entry whose record vanished stays", () => {
    const prev = [{ id: "x", command: "c", description: "d", state: "done", startedAt: 1, endedAt: 2, doneAt: WALL }];
    expect(reconcileShells({ ...base, previous: prev, records: [], now: WALL + 1 })).toHaveLength(1);
  });
  test("parent dead clears both", () => {
    const records = [rec("a", "running", 100)];
    expect(reconcileShells({ ...base, records, parentLive: false, now: WALL })).toEqual([]);
    expect(reconcileShellHistory({ ...base, records, parentLive: false })).toEqual([]);
  });
});

describe("real transcript shapes", () => {
  const real = () => {
    const log = new ShellLog();
    log.feed(readFileSync(new URL("./fixtures/claude/shell-session-real.jsonl", import.meta.url), "utf8"));
    return log.records();
  };
  test("explicit, auto-backgrounded and monitor starts; end statuses", () => {
    const r = real();
    expect(r.map((s) => [s.id, s.kind, s.status, s.description])).toEqual([
      ["bwatch01", "shell", "done", "Watch build"],
      ["bslow02", "shell", "killed", "Slow tests"],
      ["bnodesc3", "shell", "killed", "sleep 500"],
      ["bmon04", "monitor", "done", "Wait for deploy"],
    ]);
    expect(r[1].command).toBe("make slow-test\nmore");
    expect(r[0].startedAt).toBe(ms("2026-11-26T10:00:01.000Z"));
    expect(r[0].endedAt).toBe(ms("2026-11-26T10:04:00.000Z"));
    expect(r[3].endedAt).toBe(ms("2026-11-26T10:05:00.000Z"));
  });
  test("auto-background works in streamed chunks and without the use line", () => {
    const log = new ShellLog();
    const use = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t9", name: "Bash", input: { command: "sleep 9", timeout: 1000 } }] } });
    const res = JSON.stringify({ type: "user", timestamp: T0, message: { content: [{ type: "tool_result", tool_use_id: "t9" }] }, toolUseResult: { backgroundTaskId: "b9", timedOutAfterMs: 1000 } });
    expect(log.feed(use + "\n")).toBe(false);
    expect(log.feed(res + "\n")).toBe(true);
    expect(log.records()[0]).toMatchObject({ id: "b9", command: "sleep 9", description: "sleep 9", status: "running" });
  });
  test("plain foreground Bash without a task id is not a shell", () => {
    const log = new ShellLog();
    feed(log, [JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }] } }),
      JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1" }] }, toolUseResult: { stdout: "x" } })]);
    expect(log.records()).toEqual([]);
  });
  test("monitor kind survives reconcile", () => {
    const [mon] = real().filter((s) => s.kind === "monitor");
    const hist = reconcileShellHistory({ records: [mon], parentLive: true });
    expect(hist[0]).toMatchObject({ kind: "monitor", state: "done" });
  });
});
