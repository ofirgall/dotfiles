import { describe, expect, test } from "bun:test";
import { DEFAULT_FORK_GLYPH, forkOf, DEFAULT_STATUS_GLYPHS, animationMs, glyphFor, mostUrgent, normalizeGlyphMap, statusColor } from "../glyphs.js";

describe("normalizeGlyphMap", () => {
  test("defaults", () => {
    const m = normalizeGlyphMap(undefined);
    expect(m.working).toEqual(["●"]);
    expect(m.idle).toEqual(["○"]);
    expect(m.unknown).toEqual(["·"]);
    expect(DEFAULT_STATUS_GLYPHS.blocked).toBe("●");
  });
  test("string becomes one frame, lists keep order", () => {
    const m = normalizeGlyphMap({ blocked: "!", working: ["⠋", "⠙", "⠹"] });
    expect(m.blocked).toEqual(["!"]);
    expect(m.working).toEqual(["⠋", "⠙", "⠹"]);
  });
  test("empty frames dropped, all-empty or invalid falls back", () => {
    const m = normalizeGlyphMap({ working: ["", "a", "b"], done: "", idle: [], unknown: 5, blocked: null });
    expect(m.working).toEqual(["a", "b"]);
    expect(m.done).toEqual(["●"]);
    expect(m.idle).toEqual(["○"]);
    expect(m.unknown).toEqual(["·"]);
    expect(m.blocked).toEqual(["●"]);
  });
  test("whitespace glyph is kept", () => {
    expect(normalizeGlyphMap({ unknown: " " }).unknown).toEqual([" "]);
  });
  test("non-object input", () => {
    expect(normalizeGlyphMap("x").idle).toEqual(["○"]);
    expect(normalizeGlyphMap([1]).idle).toEqual(["○"]);
  });
});

describe("glyphFor (frame stepping source)", () => {
  const m = normalizeGlyphMap({ working: ["a", "b", "c"], idle: "i" });
  test("list gives frames", () => {
    expect(glyphFor(m, "working")).toEqual({ text: "a", frames: ["a", "b", "c"] });
  });
  test("single glyph has no frames, so nothing animates", () => {
    expect(glyphFor(m, "idle")).toEqual({ text: "i", frames: null });
  });
  test("unknown status uses the unknown glyph", () => {
    expect(glyphFor(m, "weird").text).toBe("·");
  });
  test("returned frames are a copy", () => {
    const g = glyphFor(m, "working");
    g.frames.push("x");
    expect(m.working.length).toBe(3);
  });
});

describe("mostUrgent", () => {
  test("blocked > working > done > idle", () => {
    expect(mostUrgent(["idle", "working", "blocked"])).toBe("blocked");
    expect(mostUrgent(["idle", "done", "working"])).toBe("working");
    expect(mostUrgent(["idle", "done"])).toBe("done");
    expect(mostUrgent(["idle"])).toBe("idle");
  });
  test("none", () => {
    expect(mostUrgent([])).toBeNull();
    expect(mostUrgent(["unknown"])).toBeNull();
    expect(mostUrgent(undefined)).toBeNull();
  });
});

describe("statusColor", () => {
  const theme = { working: "#fa0", blocked: "#f00", unknown: "#999" };
  test("theme default", () => expect(statusColor(theme, {}, "working")).toBe("#fa0"));
  test("own color wins", () => expect(statusColor(theme, { working: "#123456" }, "working")).toBe("#123456"));
  test("falls back to unknown", () => expect(statusColor(theme, null, "done")).toBe("#999"));
  test("no theme", () => expect(statusColor(null, null, "done")).toBeNull());
});

describe("animationMs", () => {
  test("default 120", () => {
    expect(animationMs(undefined)).toBe(120);
    expect(animationMs("80")).toBe(120);
    expect(animationMs(NaN)).toBe(120);
  });
  test("minimum 16", () => {
    expect(animationMs(1)).toBe(16);
    expect(animationMs(16)).toBe(16);
    expect(animationMs(80)).toBe(80);
  });
});

describe("forkOf", () => {
  test("default glyph is nf-oct-repo_forked", () => expect(DEFAULT_FORK_GLYPH).toBe("\u{F402}"));
  test("the trimmed parent id, else null", () => {
    expect(forkOf({ "claude.forked_from": " abc " })).toBe("abc");
    expect(forkOf({ "claude.forked_from": "" })).toBeNull();
    expect(forkOf({ "claude.forked_from": "  " })).toBeNull();
    expect(forkOf({ "claude.forked_from": 5 })).toBeNull();
    expect(forkOf({})).toBeNull();
    expect(forkOf(undefined)).toBeNull();
  });
});
