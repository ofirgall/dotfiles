// Pull request tokens beside a space's branch (the TUI's pr_* tokens), from the
// shared doc `herdr.pull-requests`, plus the poller lease and the doc size fit. Pure.

export const PR_GLYPHS = {
  conflict: "\u{F182B}",
  approved: "\u{F0008}",
  changes: "\u{F12DF}",
  required: "\u{F0208}",
  threads: "\u{F017A}",
  bot_threads: "\u{F06A9}",
  ci_pass: "\u{F058}",
  ci_fail: "\u{F530}",
  ci_pending: "\u{F4A0}",
  queued: "\u{F4DB}",
  merged: "\u{EBAB}",
  draft: "\u{25CC}",
};

/**
 * PRs of the doc by head branch: Map<branch, pr>. An open PR wins; a branch with none gets its
 * newest recently merged one (the doc keeps those for the pull-requests mod's `merged_hours`).
 * Default branches are left out.
 */
export function prsByBranch(value) {
  const out = new Map();
  const repos = value && typeof value.repos === "object" && value.repos ? value.repos : {};
  const add = (list, into) => {
    for (const pr of Array.isArray(list) ? list : []) {
      if (!pr || typeof pr.branch !== "string" || !pr.branch || ["main", "master"].includes(pr.branch)) continue;
      const had = into.get(pr.branch);
      if (!had || pr.number > had.number) into.set(pr.branch, pr);
    }
  };
  const merged = new Map();
  for (const repo of Object.values(repos)) {
    add(repo?.open, out);
    add(repo?.merged, merged);
  }
  for (const [branch, pr] of merged) if (!out.has(branch)) out.set(branch, pr);
  return out;
}

/**
 * The tokens of a PR, in the TUI's order: conflict, CI, threads (human, bot), review, then the
 * number. [{ kind, text, tone, tip }]; tone is a theme role the renderer colors. As in the TUI,
 * a merged or queued PR is settled: it carries only that signal and the number.
 */
export function prTokens(pr) {
  if (!pr) return [];
  const id = { kind: "id", text: `${pr.draft && !pr.merged_at && !pr.queued ? PR_GLYPHS.draft : ""}#${pr.number}`, tone: "index", color: "id", tip: pr.title || `#${pr.number}`, url: pr.url || null };
  if (pr.merged_at) return [{ kind: "merged", text: PR_GLYPHS.merged, tone: "merged", color: "merged", tip: "Merged" }, id];
  if (pr.queued) return [{ kind: "queued", text: PR_GLYPHS.queued, tone: "accent", color: "queued", tip: "In the merge queue" }, id];
  const out = [];
  if (pr.conflict) out.push({ kind: "conflict", text: PR_GLYPHS.conflict, tone: "blocked", color: "conflict", tip: "Merge conflict" });
  if (pr.ci === "pass") out.push({ kind: "ci", text: PR_GLYPHS.ci_pass, tone: "pass", color: "ci_pass", tip: "Checks passed" });
  else if (pr.ci === "fail") out.push({ kind: "ci", text: PR_GLYPHS.ci_fail, tone: "blocked", color: "ci_fail", tip: "Checks failed" });
  else if (pr.ci === "pending") out.push({ kind: "ci", text: PR_GLYPHS.ci_pending, tone: "working", color: "ci_run", tip: "Checks running", pulse: true });
  const th = pr.threads || {};
  if (th.human > 0) out.push({ kind: "threads", text: PR_GLYPHS.threads, count: th.human, tone: "foreground", color: "human_threads", tip: `${th.human} open review threads` });
  if (th.bot > 0) out.push({ kind: "bot", text: PR_GLYPHS.bot_threads, count: th.bot, tone: "bot", color: "bot_threads", tip: `${th.bot} open bot threads` });
  if (pr.review === "approved") out.push({ kind: "review", text: PR_GLYPHS.approved, tone: "pass", color: "approved", tip: "Approved" });
  else if (pr.review === "changes") out.push({ kind: "review", text: PR_GLYPHS.changes, tone: "working", color: "changes", tip: "Changes requested" });
  else if (pr.review === "required") out.push({ kind: "review", text: PR_GLYPHS.required, tone: "accent", color: "review", tip: "Review required" });
  out.push(id);
  return out;
}

/**
 * The branch an agent row looks its PR up by, or null when the space's header already shows it:
 * the agent's own checkout (its pane's folder) is on another branch than the space's (another
 * worktree, another repo). agentGit / spaceGit: main.js check() infos, or null (not a repo).
 */
export function agentPrBranch(agentGit, spaceGit) {
  const branch = agentGit?.branch;
  if (!branch || branch === "(detached)") return null;
  if (spaceGit && spaceGit.repo === agentGit.repo && spaceGit.branch === branch) return null;
  return branch;
}

/**
 * Who works on each branch: { [branch]: { agents: [address], spaces: [spaceId] } }. An agent counts
 * by its own checkout's branch, a space by its checkout's. Default branches and "(detached)" are
 * left out. agentGit / spaceGit: main.js check() infos, or null (not a repo). Published as the
 * shared value `tree-sidebar.branch-agents`, which the pull-requests panel's PR card reads.
 */
export function branchAgents({ agents = [], spaces = [], agentGit, spaceGit }) {
  const out = {};
  const slot = (branch) => {
    if (!branch || branch === "(detached)" || ["main", "master"].includes(branch)) return null;
    return (out[branch] ??= { agents: [], spaces: [] });
  };
  for (const a of agents) slot(agentGit(a)?.branch)?.agents.push(a.address);
  for (const s of spaces) slot(spaceGit(s)?.branch)?.spaces.push(s.id);
  return out;
}

// Single-poller lease stored in the herdr.pull-requests doc.
// Whether `me` may poll: nobody holds the lease, I hold it, or it expired.
export function shouldPoll(doc, me, now) {
  const lease = doc && doc.lease;
  if (!lease || !lease.owner) return true;
  if (lease.owner === me) return true;
  return !(Number.isFinite(lease.expires) && lease.expires > now);
}

export function nextLease(me, now, ttl) {
  return { owner: me, expires: now + ttl };
}

export const MAX_DOC_BYTES = 900000; // doc values are limited to 1 MiB of JSON

/** Bytes of a string's UTF-8 encoding (no TextEncoder in the mod runtime). */
export function utf8Length(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

// Keeps a doc value under the doc size limit: first drops the check lists,
// then merged PRs, then the open PRs from the end.
export function fit(value, max = MAX_DOC_BYTES) {
  const size = () => utf8Length(JSON.stringify(value));
  if (size() <= max) return value;
  const repos = Object.values(value.repos || {});
  for (const r of repos) for (const pr of r.open) pr.checks = [];
  if (size() <= max) return value;
  for (const r of repos) r.merged = [];
  while (size() > max) {
    const biggest = repos.reduce((a, b) => (b.open.length > a.open.length ? b : a), repos[0]);
    if (!biggest || biggest.open.length === 0) break;
    biggest.open.pop();
  }
  return value;
}

/**
 * The block height (layout px) for a fit: never taller than its content (`want`). It follows the
 * content while the block sits at the last fit (`last`) or is sized by weight; a block dragged
 * smaller stays so, and one dragged taller comes back to the content. Null: leave it.
 */
export function fitHeight(size, want, last) {
  if (!(want > 0)) return null;
  const px = size?.px;
  if (typeof px !== "number" || px === last || px > want) return px === want ? null : want;
  return null;
}
