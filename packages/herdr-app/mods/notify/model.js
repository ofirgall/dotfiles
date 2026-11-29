// Pure logic for the notify mod (herdr-notify for herdr-app). No imports from the app.
//
// The handshake with the zsh hook (herdr-notify/shell/herdr-notify.zsh):
//   watch: the mod writes <state>/herdr-notify/hc-<terminal>.watch
//   done:  the hook removes it and labels the terminal notify.done=<seq>:<exit> and
//          notify.cmd=<command>; the mod posts the notifications and clears both labels.

export const SHARED_KEY = "notify.watched";
export const DONE = "notify.done";
export const CMD = "notify.cmd";

/** The hook's state dir (XDG_STATE_HOME is not set on this machine: its default). */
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

/**
 * One poll. watched: addresses being watched; terminals: the app's terminals();
 * missing: { address: consecutive polls not seen }. Returns
 *   done:  [{ terminal, status, cmd }] that finished (notify, clear labels, stop watching)
 *   gone:  addresses whose terminal ended or vanished (stop watching, remove sentinel)
 *   watched, missing: the next state.
 * A terminal must be missing for `grace` polls in a non-empty list before it counts
 * as gone, so a list still loading after a reload doesn't drop every watch.
 */
export function poll(watched, terminals, missing = {}, grace = 3) {
  const byAddress = new Map(terminals.map((t) => [t.address, t]));
  const done = [], gone = [], next = [], nextMissing = {};
  for (const a of watched) {
    const t = byAddress.get(a);
    const d = parseDone(t?.labels?.[DONE]);
    if (d) {
      done.push({ terminal: a, status: d.status, cmd: t.labels?.[CMD] ?? "" });
    } else if (t && t.state !== "finished" && t.state !== "ended") {
      next.push(a);
    } else if (t) {
      gone.push(a);
    } else {
      const n = (missing[a] ?? 0) + (terminals.length ? 1 : 0);
      if (n >= grace) gone.push(a);
      else {
        next.push(a);
        nextMissing[a] = n;
      }
    }
  }
  return { done, gone, watched: next, missing: nextMissing };
}
