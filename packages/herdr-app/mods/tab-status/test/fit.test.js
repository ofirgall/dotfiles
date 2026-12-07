import { expect, test } from "bun:test";
import { nameCap, NAME_FLOOR } from "../fit.js";

const tabs = [{ chrome: 40, name: 60 }, { chrome: 40, name: 300 }, { chrome: 40, name: 400 }];
// Room for names: view - 120 chrome - 2 * 3 gaps - 6 spare = view - 132.

test("whole names when they fit", () => {
  expect(nameCap(tabs, 132 + 760, 3)).toBe(Infinity);
});

test("short names stay whole, long ones share the rest", () => {
  expect(nameCap(tabs, 132 + 660, 3)).toBe(300);
  expect(nameCap(tabs, 132 + 560, 3)).toBe(250);
});

test("never under the floor; unmeasured keeps the floor", () => {
  expect(nameCap(tabs, 200, 3)).toBe(NAME_FLOOR);
  expect(nameCap([{ chrome: null, name: 60 }], 1000)).toBe(NAME_FLOOR);
});
