// Clicking an agent's row from another tab, when that tab is zoomed onto something that hides the
// agent (a web pane zoomed beside it), brings the tab back as it was left: `tab.select` keeps its
// focus and zoom, where `agent.focus` would widen the zoom to show the agent. Clicked again, from
// the tab itself, the row focuses the agent as always.

const find = (node, id) => {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return null;
};

/** The command an agent row's click runs: [name, args]. `shownTab`: the tab on screen;
 *  `layout`: `tabLayout(agent.tab)`. */
export function agentClick(agent, shownTab, layout) {
  if (agent.tab && agent.pane && agent.tab !== shownTab && layout?.zoomed) {
    const zoomed = find(layout.root, layout.zoomed);
    if (zoomed && !find(zoomed, agent.pane)) return ["tab.select", { id: agent.tab }];
  }
  return ["agent.focus", { terminal: agent.address }];
}
