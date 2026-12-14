// Pull request glyphs and their order, from the fork's
// src/client/shell/pull_request_sidebar.rs. Pure. Not the status glyphs.

export const GLYPHS = {
  conflict: "\u{F182B}",
  approved: "\u{F0008}",
  changes: "\u{F12DF}",
  required: "\u{F0208}",
  threads: "\u{F017A}",
  bot_threads: "\u{F06A9}",
  ci_pass: "\u{F058}",
  ci_fail: "\u{F530}",
  ci_pending: "\u{F4A0}", // nf-oct-checklist, as tree-sidebar's PR token (pulsing)
  draft: "\u{25CC}",
  queued: "\u{F4DB}",
  merged: "\u{EBAB}",
  warning: "\u{26A0}",
  skipped: "\u{2013}",
  expand: "\u{25B8}",
  collapse: "\u{25BE}",
};

// Color keys of the `colors` prop (see plan section 3).
export const COLOR_KEYS = [
  "conflict", "approved", "changes", "review", "human_threads", "bot_threads",
  "ci_pass", "ci_fail", "ci_run", "queued", "merged", "id", "header",
];

// Status glyphs of a PR, in display order: conflict, review, human threads,
// bot threads, queued, merged, checks (last, beside the checks toggle).
// Returns [{ text, color (a COLOR_KEYS key), bold }].
export function statusGlyphs(pr) {
  const out = [];
  if (pr.conflict) out.push({ text: GLYPHS.conflict, color: "conflict", bold: true });
  if (pr.review === "approved") out.push({ text: GLYPHS.approved, color: "approved", bold: false });
  else if (pr.review === "changes") out.push({ text: GLYPHS.changes, color: "changes", bold: true });
  else if (pr.review === "required") out.push({ text: GLYPHS.required, color: "review", bold: true });
  const threads = pr.threads || {};
  if (threads.human > 0) out.push({ text: GLYPHS.threads + threads.human, color: "human_threads", bold: true });
  if (threads.bot > 0) out.push({ text: GLYPHS.bot_threads + threads.bot, color: "bot_threads", bold: false });
  if (pr.queued) out.push({ text: GLYPHS.queued, color: "queued", bold: true });
  if (pr.merged_at) out.push({ text: GLYPHS.merged, color: "merged", bold: true });
  if (pr.ci === "pass") out.push({ text: GLYPHS.ci_pass, color: "ci_pass", bold: false });
  else if (pr.ci === "fail") out.push({ text: GLYPHS.ci_fail, color: "ci_fail", bold: true });
  else if (pr.ci === "pending") out.push({ text: GLYPHS.ci_pending, color: "ci_run", bold: false, pulse: true });
  return out;
}

// One check line: { text, color, bold, dim }. Skipped/none checks are dim.
export function checkGlyph(state) {
  if (state === "pass") return { text: GLYPHS.ci_pass, color: "ci_pass", bold: false, dim: false };
  if (state === "fail") return { text: GLYPHS.ci_fail, color: "ci_fail", bold: true, dim: false };
  if (state === "pending") return { text: GLYPHS.ci_pending, color: "ci_run", bold: false, dim: false, pulse: true };
  return { text: GLYPHS.skipped, color: null, bold: false, dim: true };
}

// Whether a PR has any check to toggle.
export function hasChecks(pr) {
  const c = pr.ci_counts || {};
  return (pr.checks || []).length > 0 || c.pass > 0 || c.fail > 0 || c.pending > 0 || c.skipped > 0;
}
