import { describe, expect, test } from "bun:test";
import { clickOpens, parseClickMode } from "../links.js";

describe("click modes", () => {
  const none = { shift: false, control: false, alt: false, platform: false, function: false };
  test("parse", () => {
    expect(parseClickMode("click")).toEqual({ mode: "click" });
    expect(parseClickMode(" OFF ")).toEqual({ mode: "off" });
    expect(parseClickMode("ctrl")).toEqual({ mode: "modifier", mods: { control: true, alt: false, platform: false } });
    expect(parseClickMode("option+cmd")).toEqual({ mode: "modifier", mods: { control: false, alt: true, platform: true } });
    expect(parseClickMode("Command")).toEqual({ mode: "modifier", mods: { control: false, alt: false, platform: true } });
    expect(parseClickMode("shift")).toBeNull();
    expect(parseClickMode("ctrl+shift")).toBeNull();
    expect(parseClickMode("")).toBeNull();
    expect(parseClickMode(3)).toBeNull();
  });
  test("click mode needs no modifiers, ignores shift", () => {
    const m = parseClickMode("click");
    expect(clickOpens(m, none)).toBe(true);
    expect(clickOpens(m, { ...none, shift: true })).toBe(true);
    expect(clickOpens(m, { ...none, control: true })).toBe(false);
  });
  test("modifier mode is exact", () => {
    const m = parseClickMode("ctrl");
    expect(clickOpens(m, none)).toBe(false);
    expect(clickOpens(m, { ...none, control: true })).toBe(true);
    expect(clickOpens(m, { ...none, control: true, shift: true })).toBe(true);
    expect(clickOpens(m, { ...none, control: true, alt: true })).toBe(false);
  });
  test("off and invalid never open", () => {
    expect(clickOpens(parseClickMode("off"), none)).toBe(false);
    expect(clickOpens(null, none)).toBe(false);
  });
});
