// Timing text for subagent and shell rows (port of fork client/shell/subagent_timing.rs).
// Pure: the caller passes `now` in epoch milliseconds.

// How often the sidebar repaints while a running row with a timer is visible.
export const TICK_MS = 1000;

function coarse(secs) {
  const minutes = Math.floor(secs / 60);
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h${minutes % 60}m`;
  const hours = Math.floor(minutes / 60);
  return `${Math.floor(hours / 24)}d${hours % 24}h`;
}

// Elapsed time, second precision under an hour: 45s, 2m14s, 1h3m, 2d4h.
export function formatElapsed(secs) {
  secs = Math.max(0, Math.floor(secs));
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m${secs % 60}s`;
  return coarse(secs);
}

// Coarse age: 45s, 3m, 1h3m, 2d4h.
export function formatAgo(secs) {
  secs = Math.max(0, Math.floor(secs));
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m`;
  return coarse(secs);
}

const sub = (a, b) => Math.max(0, a - b);

// Right-aligned timing text of a row, or null when its times are unknown.
// running: elapsed since start. Any ended state (done, finished, interrupted,
// failed, killed): "<ran>·<ago> ago", or "<ago> ago" when the start is unknown.
export function rowTiming(state, startedMs, endedMs, nowMs) {
  if (state === "running") {
    if (startedMs == null) return null;
    return formatElapsed(sub(nowMs, startedMs) / 1000);
  }
  if (endedMs == null) return null;
  const ago = formatAgo(sub(nowMs, endedMs) / 1000);
  if (startedMs == null) return `${ago} ago`;
  return `${formatElapsed(sub(endedMs, startedMs) / 1000)}·${ago} ago`;
}
