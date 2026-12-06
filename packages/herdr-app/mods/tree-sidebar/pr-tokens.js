// Pull request tokens beside a space's branch (the TUI's pr_* tokens), from the
// pull-requests mod's shared doc `ofir.pull-requests`. Pure.

export const PR_DOC = "ofir.pull-requests";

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
  const id = { kind: "id", text: `${pr.draft && !pr.merged_at && !pr.queued ? PR_GLYPHS.draft : ""}#${pr.number}`, tone: "index", tip: pr.title || `#${pr.number}`, url: pr.url || null };
  if (pr.merged_at) return [{ kind: "merged", text: PR_GLYPHS.merged, tone: "merged", tip: "Merged" }, id];
  if (pr.queued) return [{ kind: "queued", text: PR_GLYPHS.queued, tone: "accent", tip: "In the merge queue" }, id];
  const out = [];
  if (pr.conflict) out.push({ kind: "conflict", text: PR_GLYPHS.conflict, tone: "blocked", tip: "Merge conflict" });
  if (pr.ci === "pass") out.push({ kind: "ci", text: PR_GLYPHS.ci_pass, tone: "pass", tip: "Checks passed" });
  else if (pr.ci === "fail") out.push({ kind: "ci", text: PR_GLYPHS.ci_fail, tone: "blocked", tip: "Checks failed" });
  else if (pr.ci === "pending") out.push({ kind: "ci", text: PR_GLYPHS.ci_pending, tone: "working", tip: "Checks running", pulse: true });
  const th = pr.threads || {};
  if (th.human > 0) out.push({ kind: "threads", text: PR_GLYPHS.threads, count: th.human, tone: "foreground", tip: `${th.human} open review threads` });
  if (th.bot > 0) out.push({ kind: "bot", text: PR_GLYPHS.bot_threads, count: th.bot, tone: "bot", tip: `${th.bot} open bot threads` });
  if (pr.review === "approved") out.push({ kind: "review", text: PR_GLYPHS.approved, tone: "pass", tip: "Approved" });
  else if (pr.review === "changes") out.push({ kind: "review", text: PR_GLYPHS.changes, tone: "working", tip: "Changes requested" });
  else if (pr.review === "required") out.push({ kind: "review", text: PR_GLYPHS.required, tone: "accent", tip: "Review required" });
  out.push(id);
  return out;
}
