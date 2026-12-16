// Where a new tab opens. Pure: main.js feeds it the app's lists.

/** A terminal's folder: the one Claude says it works in, else its foreground program's (as tree-sidebar/worktree-spaces.js). */
export function programFolder(t) {
  const fg = t?.foreground, label = t?.labels?.["claude.cwd"];
  const claude = /(^|\/)claude$/.test(fg?.argv?.[0] ?? "");
  return (claude && label) || fg?.cwd || "";
}

/**
 * newTabPlan({ tab, pane, agents, panes }) -> { address, pane, cwd } | null
 * The agent a new tab in `tab` follows into its worktree (new-tab.here): the one in the
 * focused `pane` when there is one, else the tab's first agent; `pane` is the pane whose live
 * folder the plain tab.new would inherit (the focused one, else the tab's first terminal).
 */
export function newTabPlan({ tab, pane = null, agents = [], panes = [] }) {
  if (!tab) return null;
  const a = agents.find((x) => x.tab === tab && x.pane === pane) ?? agents.find((x) => x.tab === tab);
  if (!a) return null;
  const from = panes.find((p) => p.pane === pane && p.tab === tab && p.cwd) ?? panes.find((p) => p.tab === tab && p.cwd);
  return { address: a.address, pane: from?.pane ?? null, cwd: from?.cwd ?? null };
}

/** The folder a new tab opens in: the agent's worktree when it isn't the one the tab.new folder is in, else null (the default). */
export function newTabFolder(agentTop, paneTop) {
  return agentTop && agentTop !== paneTop ? agentTop : null;
}
