// Sidekick (KoalaVim's AI agents in their own panes): Alt+a, Ctrl+e and the prompt-edit
// round trip; F8 restarts a plain Claude or Codex chat in place. Sidekick labels each
// agent it starts with the Neovim terminal that started it.
export const HOST_LABEL = "sidekick.host";

const KEYS = { sidekick_minimize: "alt-a", sidekick_edit: "ctrl-e", sidekick_restart: "f8" };

const paneOf = (paneList, terminal) => paneList.find((p) => p.terminal === terminal);

/** A Claude or Codex chat runs in front of this terminal: F8 restarts it (fork.restart). */
const runsChat = (t) => ["claude", "codex"].includes(t?.session?.agent) && t.program?.key === t.session.agent;

/** The label's terminal as this window names it. Sidekick labels the agent with its host
 *  as that machine's core knows it (`t4`); a window viewing the machine calls it `vps/t4`. */
export const hostOf = (agent, label) => {
  const slash = agent.lastIndexOf("/");
  return slash < 0 || label.includes("/") ? label : `${agent.slice(0, slash)}/${label}`;
};

/** Steps ([command, args] pairs) for a sidekick command, or null when `cmd` isn't one.
 *  `restore` (host terminal -> agent terminal) remembers an agent zoom taken off for an edit. */
export function sidekickPlan(cmd, focusedInfo, terminalList, paneList, restore) {
  if (cmd in KEYS) {
    const id = focusedInfo?.shown ?? focusedInfo?.terminal;
    const term = id ? terminalList.find((t) => t.address === id) : null;
    const label = term?.labels?.[HOST_LABEL];
    const host = label ? hostOf(id, label) : null;
    const hostPane = host ? paneOf(paneList, host) : null;
    // F8 in a Claude or Codex pane: the fork mod resumes the same chat in place.
    if (cmd === "sidekick_restart" && !label && runsChat(term)) return [[`fork.restart:${id}`, {}]];
    // Any other terminal (or an agent whose Neovim isn't shown) gets its key.
    if (!hostPane) return id ? [["terminal.send_key", { keys: KEYS[cmd], terminal: id }]] : [];
    // Ctrl+e: the agent opens $EDITOR, which sidekick sends to its Neovim.
    if (cmd === "sidekick_edit") return [["terminal.send_key", { keys: "ctrl-g", terminal: id }]];
    // F8: restart the agent's Neovim (KoalaVim's F8), even while it's hidden.
    if (cmd === "sidekick_restart") return [["terminal.send_key", { keys: "f8", terminal: host }]];
    // Alt+a: hide the agent by zooming its Neovim. Focusing a pane of a zoomed tab
    // moves the zoom to it, so only an unzoomed tab needs the toggle.
    const steps = [["pane.focus", { pane: hostPane.pane }]];
    if (!paneList.some((p) => p.tab === hostPane.tab && p.zoomed)) steps.push(["pane.zoom", { pane: hostPane.pane }]);
    return steps;
  }

  // Ctrl+Alt+n: show the panes Alt+Shift+n (pane.minimize) hid in the focused tab.
  if (cmd === "show_hidden") {
    const id = focusedInfo?.shown ?? focusedInfo?.terminal;
    const tab = (id ? paneOf(paneList, id) : null)?.tab ?? focusedInfo?.tab;
    return paneList.filter((p) => p.tab === tab && p.minimized).map((p) => ["pane.minimize", { pane: p.pane, mode: "off" }]);
  }

  // `editor_enter:<agent>:<host>` / `editor_leave:<agent>:<host>`, from Neovim's editor proxy.
  const [verb, agent, host] = cmd.split(":");
  if ((verb !== "editor_enter" && verb !== "editor_leave") || !agent || !host) return null;
  const agentPane = paneOf(paneList, agent);
  const hostPane = paneOf(paneList, host);
  const steps = [];
  if (verb === "editor_enter") {
    // Unzoom first: focusing Neovim in a zoomed tab would hand it the agent's zoom.
    if (agentPane?.zoomed) {
      steps.push(["pane.zoom", { pane: agentPane.pane, mode: "off" }]);
      restore.set(host, agent);
    } else {
      restore.delete(host);
    }
    if (hostPane) steps.push(["pane.focus", { pane: hostPane.pane }]);
    return steps;
  }
  const rezoom = restore.get(host) === agent;
  restore.delete(host);
  if (agentPane) {
    steps.push(["pane.focus", { pane: agentPane.pane }]);
    // Its zoom group (with a preview beside it) when it had one, else the agent alone.
    if (rezoom && !agentPane.zoomed) steps.push(["pane.zoom_group", { pane: agentPane.pane, mode: "on" }]);
  }
  return steps;
}
