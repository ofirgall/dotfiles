// Pure logic for watching a terminal and reporting its command's end (the notify mod, the phone host).
//
// The handshake with the zsh hook (herdr-notify/shell/herdr-notify.zsh):
//   watch: the mod writes <state>/herdr-notify/hc-<terminal>.watch
//   done:  the hook removes it and labels the terminal notify.done=<seq>:<exit> and
//          notify.cmd=<command>; the mod posts the notifications and clears both labels.

/** Label on a watched terminal: `herdr.watch=1` while watched, written empty to unwatch. */
export const WATCH_LABEL = "herdr.watch";
export const DONE = "notify.done";
export const CMD = "notify.cmd";

/** Whether a terminal's labels mark it watched (non-empty `herdr.watch`). */
export const isWatched = (labels) => typeof labels?.[WATCH_LABEL] === "string" && labels[WATCH_LABEL] !== "";

/** The hook's state dir: `<home>/.local/state/herdr-notify`. */
export const stateDir = (home) => `${home}/.local/state/herdr-notify`;

/** Sentinel for a local terminal address; null for one on another machine (`vps/t3`). */
export function sentinel(home, terminal) {
  if (!terminal || terminal.includes("/")) return null;
  return `${stateDir(home)}/hc-${terminal}.watch`;
}

/** `notify.done` = "<seq>:<exit>" → { seq, status }; null when absent or malformed. */
export function parseDone(value) {
  if (typeof value !== "string") return null;
  const i = value.lastIndexOf(":");
  if (i <= 0) return null;
  return { seq: value.slice(0, i), status: value.slice(i + 1) };
}

/** "<space>|<tab>" for a terminal, as the TUI plugin titled it. */
export function titleFor(terminal, panes, spaces) {
  const pane = panes.find((p) => p.terminal === terminal);
  for (const s of spaces) {
    const tab = s.tabs.find((t) => t.id === pane?.tab);
    if (tab) return `${s.name}|${tab.name}`;
  }
  return `herdr|${terminal}`;
}

export function body(cmd, status) {
  return cmd ? `${cmd} finished (exit ${status})` : `finished (exit ${status})`;
}
