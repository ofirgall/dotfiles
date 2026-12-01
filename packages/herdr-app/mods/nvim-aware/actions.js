// Port of the TUI's herdr-nvim-aware plugin: each action hands its key to Neovim
// when Neovim runs in the focused terminal, otherwise runs the herdr command.
export const ACTIONS = {
  left: { key: "ctrl-h", run: ["pane.go", { direction: "left" }] },
  down: { key: "ctrl-j", run: ["pane.go", { direction: "down" }] },
  up: { key: "ctrl-k", run: ["pane.go", { direction: "up" }] },
  right: { key: "ctrl-l", run: ["pane.go", { direction: "right" }] },
  split_v: { key: "alt-e", run: ["pane.split", { direction: "right" }] },
  split_h: { key: "alt-o", run: ["pane.split", { direction: "down" }] },
  close: { key: "alt-w", run: ["pane.close", {}] },
  quit: { key: "alt-q", run: ["pane.close", {}] },
  zoom: { key: "alt-z", run: ["pane.zoom", {}] },
  // Outside Neovim: the extrakto mod's picker (a mod command, through run()).
  extrakto: { key: "ctrl-space", run: ["extrakto.open", {}] },
};

const VIM_KEYS = new Set(["nvim", "vim", "neovim", "kv"]);

// The program in front of the terminal. An agent's report names the pane's program
// (claude inside `kv --ai` shows as claude), so the foreground process is checked too.
const front = (t) => t.foreground?.argv?.[0]?.split("/").pop();
const isVim = (t) => VIM_KEYS.has(t.program?.key) || VIM_KEYS.has(front(t));

/** What to do for `name`: {send: key} to Neovim, {run: [command, args]}, or null. */
export function plan(name, focusedInfo, terminalList) {
  const action = ACTIONS[name];
  if (!action) return null;
  const id = focusedInfo?.shown ?? focusedInfo?.terminal;
  const term = id ? terminalList.find((t) => t.address === id || t.id === id) : null;
  if (term && isVim(term)) return { send: action.key, terminal: id };
  return { run: action.run };
}
