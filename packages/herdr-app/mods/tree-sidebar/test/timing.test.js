import { describe, expect, test } from "bun:test";
import { formatAgo, formatElapsed, rowTiming } from "../timing.js";

const ms = (s) => s * 1000;

describe("timing", () => {
  test("elapsed formats", () => {
    expect(formatElapsed(0)).toBe("0s");
    expect(formatElapsed(45)).toBe("45s");
    expect(formatElapsed(60)).toBe("1m0s");
    expect(formatElapsed(134)).toBe("2m14s");
    expect(formatElapsed(3599)).toBe("59m59s");
    expect(formatElapsed(3780)).toBe("1h3m");
    expect(formatElapsed(26 * 3600 + 120)).toBe("1d2h");
  });
  test("ago formats are coarse", () => {
    expect(formatAgo(12)).toBe("12s");
    expect(formatAgo(180)).toBe("3m");
    expect(formatAgo(194)).toBe("3m");
    expect(formatAgo(3780)).toBe("1h3m");
  });
  test("rowTiming per state", () => {
    expect(rowTiming("running", ms(100), null, ms(234))).toBe("2m14s");
    expect(rowTiming("running", null, null, ms(234))).toBeNull();
    expect(rowTiming("done", ms(100), ms(112), ms(292))).toBe("12s·3m ago");
    expect(rowTiming("interrupted", ms(0), ms(75), ms(75 + 3700))).toBe("1m15s·1h1m ago");
    expect(rowTiming("done", null, ms(10), ms(20))).toBe("10s ago");
    expect(rowTiming("done", ms(1), null, ms(20))).toBeNull();
    expect(rowTiming("running", ms(500), null, ms(100))).toBe("0s");
  });
  test("shell end states format like done", () => {
    expect(rowTiming("failed", ms(0), ms(12), ms(192))).toBe("12s·3m ago");
  });
});
