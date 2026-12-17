// The PR section's colors for a space's PR tokens, and the doc name the sidebar reads PRs from
// (the tokens themselves are agent-model/pull-requests.js). Pure.

export const PR_DOC = "ofir.pull-requests";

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
