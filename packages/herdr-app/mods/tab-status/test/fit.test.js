import { expect, test } from "bun:test";
import { fitsWhole, NAME_CAP } from "../fit.js";

test("fits when whole names add up to the bar width", () => {
  const tabs = [{ tab: 100, drawn: 60, full: 60 }, { tab: 210, drawn: NAME_CAP, full: 300 }];
  // 100 + (210 - 170 + 300) + 3 = 443
  expect(fitsWhole(tabs, 443, 3)).toBe(true);
  expect(fitsWhole(tabs, 442, 3)).toBe(false);
});

test("unmeasured tabs or bar keep the cap", () => {
  expect(fitsWhole([{ tab: 100, drawn: null, full: 60 }], 1000)).toBe(false);
  expect(fitsWhole([{ tab: 100, drawn: 60, full: 60 }], 0)).toBe(false);
  expect(fitsWhole([], 500)).toBe(true);
});
