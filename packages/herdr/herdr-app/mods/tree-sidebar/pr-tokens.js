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

// The pull-requests mod's color key of each token, and the theme key it defaults to there
// (pull-requests/main.js DEFAULT_COLOR), so a space's PR tokens look like the PR section's.
const PR_SECTION_DEFAULTS = {
  conflict: "ansi1", approved: "ansi2", changes: "ansi1", review: "ansi4", human_threads: "ansi3",
  bot_threads: "ansi3", ci_pass: "ansi2", ci_fail: "ansi1", ci_run: "ansi11", queued: "ansi11",
  merged: "ansi5", id: "dim",
};
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** The `colors` prop of the layout's pull-requests block ({} without colors), or null without the block. */
export function prSectionColors(node) {
  if (node?.content?.mod === "pull-requests") {
    const c = node.content.props?.colors;
    return c && typeof c === "object" ? c : {};
  }
  for (const child of node?.children ?? []) {
    const found = prSectionColors(child);
    if (found) return found;
  }
  return null;
}

/** A token's color as the PR section draws it: its own hex, else the theme key it defaults to. */
export function prSectionColor(colors, key, t) {
  const own = colors?.[key];
  if (typeof own === "string" && HEX.test(own)) return own;
  return t[PR_SECTION_DEFAULTS[key]] ?? null;
}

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
