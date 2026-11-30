import { describe as group, expect, test } from "bun:test";
import { appStep, describe, terminalStep } from "../sizes.js";

group("terminalStep", () => {
  test("one point at a time, rounded, within 8..32", () => {
    expect(terminalStep({ font_size: 15 }, 1).font_size).toBe(16);
    expect(terminalStep({ font_size: 15.6 }, -1).font_size).toBe(15);
    expect(terminalStep({}, 1).font_size).toBe(15);
    expect(terminalStep({ font_size: 32 }, 1).font_size).toBe(32);
  });
  test("leaves zoom and other keys", () => {
    expect(terminalStep({ zoom: 0.9, theme: "x", font_size: 15 }, 1)).toEqual({ zoom: 0.9, theme: "x", font_size: 16 });
  });
});

group("appStep", () => {
  test("zooms by 0.1 and keeps the terminal's size on screen", () => {
    const before = { zoom: 0.8999999761581421, font_size: 15 };
    const after = appStep(before, 1);
    expect(after.zoom).toBe(1);
    expect(describe(after).terminal).toBe(describe(before).terminal);
    expect(describe(appStep(after, -1)).terminal).toBe(13.5);
  });
  test("stops at 0.5 and 3", () => {
    const low = { zoom: 0.5, font_size: 14 };
    expect(appStep(low, -1)).toBe(low);
    expect(appStep({ zoom: 2.95, font_size: 14 }, 1).zoom).toBe(3);
  });
});
