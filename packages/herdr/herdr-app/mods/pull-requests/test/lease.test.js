import { test, expect } from "bun:test";
import { shouldPoll, nextLease } from "../lease.js";

test("no lease or empty doc: poll", () => {
  expect(shouldPoll(null, "a", 1000)).toBe(true);
  expect(shouldPoll({}, "a", 1000)).toBe(true);
  expect(shouldPoll({ lease: null }, "a", 1000)).toBe(true);
});
test("own lease: poll; other live lease: do not; expired: take over", () => {
  expect(shouldPoll({ lease: { owner: "a", expires: 5000 } }, "a", 1000)).toBe(true);
  expect(shouldPoll({ lease: { owner: "b", expires: 5000 } }, "a", 1000)).toBe(false);
  expect(shouldPoll({ lease: { owner: "b", expires: 1000 } }, "a", 1000)).toBe(true);
  expect(shouldPoll({ lease: { owner: "b", expires: 999 } }, "a", 1000)).toBe(true);
  expect(shouldPoll({ lease: { owner: "b" } }, "a", 1000)).toBe(true);
});
test("nextLease", () => {
  expect(nextLease("a", 1000, 360000)).toEqual({ owner: "a", expires: 361000 });
});
