// ez background jobs (`ez session new --background`, as the ez-worktree dialog starts them), read
// from `ez job list --json` ({dir, jobs}) whenever ez's jobs folder changes, and every minute in
// case the watch is reclaimed:
// - a create still running is a "creating" card under its repo's space (creating());
// - a create that finished marks its checkout's folder as new (FRESH_KEY in shared state) until
//   the person shows that space: its card is drawn green;
// - a create that failed is toasted once; clicking the toast opens its log.
// Jobs already finished or failed when this first ran aren't reported: ez's picker reports those.
// Records are never touched, so ez's picker still reports and clears them as before.

/** Shared-state key: folders of spaces made by an ez background create, not shown yet. */
export const FRESH_KEY = "tree-sidebar.ez-fresh";
/** Shared-state key: ids of finished jobs already reported. */
export const SEEN_KEY = "tree-sidebar.ez-seen";

// Failed create jobs not reported yet.
export function newFailures(jobs, seen) {
  return (jobs ?? []).filter((j) => j.kind === "create" && j.status === "failed" && !seen.has(j.id));
}

// Finished create jobs not reported yet, with the checkout they made.
export function newDone(jobs, seen) {
  return (jobs ?? []).filter((j) => j.kind === "create" && j.status === "done" && j.path && !seen.has(j.id));
}

// Creates still running: [{ id, name, repoPath, stage }].
export function running(jobs) {
  return (jobs ?? []).filter((j) => j.kind === "create" && j.status === "running" && j.repo_path)
    .map((j) => ({ id: j.id, name: j.session_name, repoPath: j.repo_path, stage: j.stage ?? null }));
}

// The toast for a failed create; clicking it opens the job's log at its end in a new tab.
export function failureToast(job) {
  return {
    title: `Couldn't create ${job.session_name}`,
    body: job.error || "The ez job failed.",
    level: "error",
    ...(job.log ? { action: { name: "tab.new", args: { name: `ez ${job.session_name}`, argv: ["less", "+G", job.log] } } } : {}),
  };
}

// The fresh folders without the one now shown, or null when it wasn't fresh.
export function seenFolder(fresh, shownFolder) {
  return shownFolder && fresh.includes(shownFolder) ? fresh.filter((f) => f !== shownFolder) : null;
}

// ez as the app finds it, else where `cargo install` puts it (the app's PATH may lack ~/.cargo/bin).
async function ezJson(exec, userHome, args) {
  let r = null;
  try { r = await exec("ez", ["--no-color", ...args], {}); } catch {}
  if ((!r || r.code === 127) && userHome) {
    try { r = await exec(`${userHome}/.cargo/bin/ez`, ["--no-color", ...args], {}); } catch { r = null; }
  }
  if (!r || r.code !== 0) return null;
  try { return JSON.parse(r.stdout); } catch { return null; }
}

const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

/**
 * deps: { exec, watchFolder, notify, home, sleep(ms), shared(key), setShared(key, value), changed() }.
 * run() loops for the sidebar's life; creating() is the running creates for render.
 */
export function makeEzJobs({ exec, watchFolder, notify, home, sleep, shared, setShared, changed }) {
  let creating = [];
  const load = () => ezJson(exec, home, ["job", "list", "--json"]);
  const apply = (now, first) => {
    const jobs = now?.jobs ?? [];
    const seen = new Set(list(shared(SEEN_KEY)));
    const failed = newFailures(jobs, seen), done = newDone(jobs, seen);
    if (!first) {
      for (const j of failed) notify(failureToast(j));
      const fresh = list(shared(FRESH_KEY));
      const add = done.map((j) => j.path).filter((p) => !fresh.includes(p));
      // The newest 20: a space closed before it was ever shown would otherwise stay listed forever.
      if (add.length) setShared(FRESH_KEY, [...fresh, ...add].slice(-20));
    }
    if (failed.length || done.length) {
      // Only ids still on disk are kept, so the list stays as short as ez's jobs folder.
      const live = new Set(jobs.map((j) => j.id));
      setShared(SEEN_KEY, [...[...seen].filter((id) => live.has(id)), ...failed.map((j) => j.id), ...done.map((j) => j.id)]);
    }
    const next = running(jobs);
    if (JSON.stringify(next) !== JSON.stringify(creating)) { creating = next; changed?.(); }
  };
  return {
    creating: () => creating,
    async run() {
      const first = await load();
      // No ez, or one without `job list`: nothing to watch.
      if (!first?.dir) return;
      // The first time ever, what's already finished is old news; after that SEEN_KEY knows.
      apply(first, shared(SEEN_KEY) === undefined || shared(SEEN_KEY) === null);
      for (;;) {
        // One sleep per pass. A watch that fails (jobs/ not made yet: ez never ran a job) waits the
        // full minute instead of ending the pass, else the loop spins and floods the host task limit.
        const tick = sleep(60_000);
        let watch = null;
        try { watch = watchFolder(first.dir); } catch {}
        const changedOrFailed = watch ? Promise.resolve(watch).then(() => true, () => false) : Promise.resolve(false);
        const fired = await Promise.race([changedOrFailed, tick.then(() => null, () => null)]);
        if (fired === false) await Promise.resolve(tick).catch(() => {});
        watch?.cancel?.();
        apply(await load(), false);
      }
    },
  };
}
