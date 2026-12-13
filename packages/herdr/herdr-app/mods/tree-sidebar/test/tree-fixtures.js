// Realistic fake shapes from defaults/herdr.d.ts, shared by the tests.
export const space = (id, o = {}) => ({
  id, index: 1, name: id, named: false, folder: `/w/${id}`, machine: null, branch: null,
  active: false, status: null, tabs: [], ...o,
});
export const agent = (address, spaceId, tabIndex, o = {}) => ({
  address, pane: `p-${address}`, space: spaceId, space_name: spaceId, tab: `t-${spaceId}-${tabIndex}`,
  tab_index: tabIndex, tab_name: String(tabIndex), status: "idle", since: null, app: "claude-code",
  program: { key: "claude", name: "Claude Code", icon: null, tint: false, tile: null, color: null, shell: false, agent: true },
  title: "", pane_name: null, seq: 0, pinned: false, focused: false, ...o,
});
export const gitInfo = (repo, linked, o = {}) => ({ name: "repo", branch: "main", ahead: 0, behind: 0, repo: JSON.stringify([null, repo]), linked, ...o });
