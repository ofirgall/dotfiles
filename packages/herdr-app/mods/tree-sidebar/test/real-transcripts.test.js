// Opt-in checks against real Claude Code transcripts on this machine.
// Run with: REAL_TRANSCRIPTS=1 bun test .local/mods/tree-sidebar/test/real-transcripts.test.js
// Reads only; prints counts, never content.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { metaId, parseMeta, subagentDir } from "../claude.js";
import { ShellLog } from "../shells.js";

const enabled = process.env.REAL_TRANSCRIPTS === "1";
const MAX_FILES = Number(process.env.REAL_TRANSCRIPTS_MAX || 200);

function projectRoots() {
  const home = homedir();
  const roots = [join(home, ".claude", "projects")];
  const swap = join(home, ".claude-swap-backup", "sessions");
  if (existsSync(swap)) for (const s of readdirSync(swap)) roots.push(join(swap, s, "projects"));
  return roots.filter((r) => existsSync(r));
}

// Main session transcripts (<root>/<project>/<session>.jsonl), newest first.
function recentTranscripts() {
  const out = [];
  for (const root of projectRoots()) {
    for (const proj of readdirSync(root)) {
      const dir = join(root, proj);
      let names;
      try {
        names = readdirSync(dir);
      } catch (_) {
        continue;
      }
      for (const n of names) {
        if (!n.endsWith(".jsonl")) continue;
        const p = join(dir, n);
        out.push({ path: p, mtime: statSync(p).mtimeMs });
      }
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, MAX_FILES).map((f) => f.path);
}

describe.skipIf(!enabled)("real transcripts", () => {
  const files = enabled ? recentTranscripts() : [];

  test("shell parsing never throws and finds every background task id", () => {
    let withShells = 0;
    let shells = 0;
    let monitors = 0;
    let ended = 0;
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      const log = new ShellLog();
      log.feed(text);
      const recs = log.records();
      // Every distinct backgroundTaskId on a real (non request-blob) result line is a shell.
      const ids = new Set();
      for (const line of text.split("\n")) {
        if (line.startsWith('{"type":"api-request-') || !line.includes("backgroundTaskId")) continue;
        const m = /"backgroundTaskId":"([^"]+)"/.exec(line);
        if (m) ids.add(m[1]);
      }
      const found = new Set(recs.filter((r) => r.kind === "shell").map((r) => r.id));
      for (const id of ids) expect(found.has(id)).toBe(true);
      if (recs.length > 0) withShells += 1;
      shells += recs.filter((r) => r.kind === "shell").length;
      monitors += recs.filter((r) => r.kind === "monitor").length;
      ended += recs.filter((r) => r.status !== "running").length;
    }
    console.log(`real transcripts: ${files.length} scanned, ${withShells} with shells, ${shells} shells, ${monitors} monitors, ${ended} ended`);
    if (files.length > 0 && process.env.REAL_TRANSCRIPTS_EXPECT_SHELLS === "1") expect(shells).toBeGreaterThan(0);
  });

  test("subagent metas parse", () => {
    let dirs = 0;
    let metas = 0;
    let running = 0;
    for (const f of files) {
      const dir = subagentDir(f);
      if (!dir || !existsSync(dir)) continue;
      dirs += 1;
      for (const n of readdirSync(dir)) {
        const id = metaId(n);
        if (!id) continue;
        const rec = parseMeta(id, readFileSync(join(dir, n), "utf8"), {});
        if (rec === null) continue; // truncated mid-write is allowed
        metas += 1;
        if (!rec.finished) running += 1;
        expect(rec.spawnDepth).toBeGreaterThanOrEqual(1);
      }
    }
    console.log(`real subagents: ${dirs} session dirs, ${metas} metas, ${running} unfinished`);
  });
});
