import { test, expect } from "bun:test";
import { fitHeight } from "../fit.js";

test("a weight-sized block fits its content", () => {
  expect(fitHeight({ weight: 1 }, 120, undefined)).toBe(120);
});

test("a block dragged taller than its content comes back", () => {
  expect(fitHeight({ px: 300 }, 120, 120)).toBe(120);
  expect(fitHeight({ px: 300 }, 120, 90)).toBe(120);
});

test("a block at the last fit follows its content", () => {
  expect(fitHeight({ px: 120 }, 150, 120)).toBe(150);
  expect(fitHeight({ px: 32 }, 150, 32)).toBe(150);
});

test("a block dragged smaller stays, and an exact fit is left alone", () => {
  expect(fitHeight({ px: 80 }, 150, 120)).toBe(null);
  expect(fitHeight({ px: 150 }, 150, 150)).toBe(null);
  expect(fitHeight({ px: 150 }, 0, 150)).toBe(null);
});
