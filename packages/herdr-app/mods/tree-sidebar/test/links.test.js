import { describe, expect, test } from "bun:test";
import { agentLinks, clickOpens, isWebUrl, parseClickMode, spaceLinks } from "../links.js";

describe("isWebUrl", () => {
  test("accepts http and https only", () => {
    expect(isWebUrl("https://example.com/a?b=1#c")).toBe(true);
    expect(isWebUrl("HTTP://example.com")).toBe(true);
    for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "ftp://x.com", "data:text/html,x", "//x.com", "https://", "https:///x", "example.com", "", null, undefined, 5, "https://a b.com", "https://a.com/\n", "xhttps://a.com"]) {
      expect(isWebUrl(bad)).toBe(false);
    }
  });
  test("caps length", () => {
    expect(isWebUrl("https://a.com/" + "x".repeat(3000))).toBe(false);
  });
});

describe("agentLinks", () => {
  test("reads ofir.link labels and drops non-web values", () => {
    expect(
      agentLinks({
        "ofir.link.pr": "https://github.com/o/r/pull/1",
        "ofir.link.bad": "javascript:alert(1)",
        "ofir.link.": "https://x.com",
        "ofir.other": "https://y.com",
        "claude.transcript": "/x",
      }),
    ).toEqual({ pr: "https://github.com/o/r/pull/1" });
    expect(agentLinks(undefined)).toEqual({});
  });
});

describe("spaceLinks", () => {
  const meta = { v: 1, spaces: { s1: { links: { ticket: "https://j.example/1", x: "file:///a" } }, s2: { skip: true } } };
  test("filters by scheme", () => {
    expect(spaceLinks(meta, "s1")).toEqual({ ticket: "https://j.example/1" });
  });
  test("missing data", () => {
    expect(spaceLinks(meta, "s2")).toEqual({});
    expect(spaceLinks(meta, "nope")).toEqual({});
    expect(spaceLinks(null, "s1")).toEqual({});
  });
});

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
