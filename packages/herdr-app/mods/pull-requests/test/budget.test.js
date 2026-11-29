import { test, expect } from "bun:test";
import { nextDelay, REFILL_GRACE_MS } from "../budget.js";

const now = Date.UTC(2026, 10, 24, 8, 55, 54);
const rate = (remaining, refillMs) => ({ remaining, reset_at: now + refillMs });
const I = 60000;

test("healthy budget or unknown keeps the interval", () => {
  expect(nextDelay({ intervalMs: I, rate: rate(4000, 1800000), backoffSteps: 3, now }))
    .toEqual({ delayMs: I, notice: null, backoffSteps: 0 });
  expect(nextDelay({ intervalMs: I, rate: null, now })).toEqual({ delayMs: I, notice: null, backoffSteps: 0 });
});

test("low budget waits for the refill plus grace, quietly", () => {
  expect(nextDelay({ intervalMs: I, rate: rate(100, 1800000), now }).delayMs).toBe(1800000 + REFILL_GRACE_MS);
  expect(nextDelay({ intervalMs: I, rate: rate(100, 1000), now }).delayMs).toBe(I);
  expect(nextDelay({ intervalMs: I, rate: rate(500, 1800000), now }).delayMs).toBe(I);
  expect(nextDelay({ intervalMs: I, rate: rate(499, 1800000), now }).notice).toBeNull();
});

test("exhausted primary limit waits for the reset and explains", () => {
  const r = nextDelay({ intervalMs: I, rate: rate(0, 1840000), limited: true, now });
  expect(r.delayMs).toBe(1840000 + REFILL_GRACE_MS);
  expect(r.notice).toBe("GitHub rate limit reached; polling resumes at 09:26 UTC");
});

test("secondary limits back off 60s doubling to 15 min until a success", () => {
  let steps = 0;
  const waits = [];
  for (let i = 0; i < 7; i++) {
    const r = nextDelay({ intervalMs: 15000, rate: rate(3000, 1800000), limited: true, backoffSteps: steps, now });
    waits.push(r.delayMs / 1000);
    steps = r.backoffSteps;
  }
  expect(waits).toEqual([60, 120, 240, 480, 900, 900, 900]);
  const last = nextDelay({ intervalMs: 15000, rate: null, limited: true, backoffSteps: steps, now });
  expect(last.notice).toBe("GitHub rate limit; retrying in 15 min");
  expect(nextDelay({ intervalMs: 15000, rate: null, backoffSteps: steps, now }).backoffSteps).toBe(0);
  expect(nextDelay({ intervalMs: 15000, rate: null, limited: true, backoffSteps: 0, now }).delayMs).toBe(60000);
});

test("other failures back off too", () => {
  expect(nextDelay({ intervalMs: 15000, failed: true, backoffSteps: 0, now }))
    .toEqual({ delayMs: 60000, notice: null, backoffSteps: 1 });
  expect(nextDelay({ intervalMs: 15000, failed: true, backoffSteps: 1, now }).delayMs).toBe(120000);
  expect(nextDelay({ intervalMs: 600000, failed: true, backoffSteps: 0, now }).delayMs).toBe(600000);
});
