// Poll scheduling from GitHub's GraphQL budget. Pure; ported from
// src/app/pull_requests.rs (schedule_after).

export const LOW_BUDGET = 500;
export const REFILL_GRACE_MS = 5000;
export const BACKOFF_BASE_MS = 60000;
export const BACKOFF_MAX_MS = 15 * 60000;

function hhmm(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
}

function backoff(steps) {
  const doublings = Math.min(Math.max(steps - 1, 0), 8);
  return Math.min(BACKOFF_BASE_MS * 2 ** doublings, BACKOFF_MAX_MS);
}

// Input:
//   intervalMs   configured poll interval
//   rate         { remaining, reset_at (epoch ms) } | null, the window as last reported
//   limited      true when GitHub refused a request for its rate limit
//   failed       true when the poll failed for another reason
//   backoffSteps consecutive limited/failed polls so far
//   now          epoch ms
// Output: { delayMs, notice, backoffSteps } (pass backoffSteps back next time).
export function nextDelay({ intervalMs, rate, limited, failed, backoffSteps, now }) {
  const steps = backoffSteps || 0;
  const refillIn = rate && Number.isFinite(rate.reset_at) ? Math.max(rate.reset_at - now, 0) : 0;
  if (limited) {
    const next = steps + 1;
    if (rate && rate.remaining === 0) {
      return {
        delayMs: Math.max(intervalMs, refillIn + REFILL_GRACE_MS),
        notice: "GitHub rate limit reached; polling resumes at " + hhmm(rate.reset_at) + " UTC",
        backoffSteps: next,
      };
    }
    const delayMs = Math.max(intervalMs, backoff(next));
    return {
      delayMs,
      notice: "GitHub rate limit; retrying in " + Math.ceil(delayMs / 60000) + " min",
      backoffSteps: next,
    };
  }
  if (failed) {
    const next = steps + 1;
    return { delayMs: Math.max(intervalMs, backoff(next)), notice: null, backoffSteps: next };
  }
  if (rate && rate.remaining < LOW_BUDGET) {
    return { delayMs: Math.max(intervalMs, refillIn + REFILL_GRACE_MS), notice: null, backoffSteps: 0 };
  }
  return { delayMs: intervalMs, notice: null, backoffSteps: 0 };
}
