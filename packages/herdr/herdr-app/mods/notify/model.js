// Poll logic for the notify mod (herdr-notify for herdr-app); the rest of the model (labels, sentinel,
// titles) is agent-model/notify.js. No imports from the app.
//
// The handshake with the zsh hook (herdr-notify/shell/herdr-notify.zsh):
//   watch: the mod writes <state>/herdr-notify/hc-<terminal>.watch
//   done:  the hook removes it and labels the terminal notify.done=<seq>:<exit> and
//          notify.cmd=<command>; the mod posts the notifications and clears both labels.

import { DONE, CMD, parseDone } from "./agent-model/notify.js";

export const SHARED_KEY = "notify.watched";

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
