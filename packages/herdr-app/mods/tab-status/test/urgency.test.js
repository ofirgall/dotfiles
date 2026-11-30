import { describe, expect, test } from "bun:test";
import { blendHex, readableFg, resolveProps, tabLook, tabStatus } from "../status.js";

const ag = (tab, status, address = `${tab}-${status}`) => ({ tab, status, address });
const theme = { foreground: "#ffffff", background: "#000000", blocked: "#ff0000", working: "#ffa500", done: "#0000ff", idle: "#00ff00", unknown: "#888888" };

describe("tabStatus", () => {
  test("blocked > working > done > idle (not the app's tab.status order)", () => {
    expect(tabStatus([ag("t", "done"), ag("t", "working")], "t")).toBe("working");
    expect(tabStatus([ag("t", "idle"), ag("t", "done")], "t")).toBe("done");
    expect(tabStatus([ag("t", "working"), ag("t", "blocked"), ag("t", "done")], "t")).toBe("blocked");
  });
  test("only the tab's own agents; none gives null", () => {
    expect(tabStatus([ag("a", "blocked")], "b")).toBeNull();
    expect(tabStatus([], "b")).toBeNull();
    expect(tabStatus(undefined, "b")).toBeNull();
  });
  test("skips listed addresses", () => {
    const list = [ag("t", "blocked", "sub"), ag("t", "idle", "lead")];
    expect(tabStatus(list, "t", new Set(["sub"]))).toBe("idle");
  });
});

describe("resolveProps", () => {
  test("defaults", () => {
    const p = resolveProps(undefined);
    expect(p.position).toBe("before");
    expect(p.animationMs).toBe(120);
    expect(p.dim).toBe(0);
    expect(p.font).toBe("JetBrainsMono Nerd Font");
    expect(p.glyphs.working).toEqual(["●"]);
    expect(p.activeBorder).toBe("accent");
    expect(resolveProps({ active_border: " #58a8e1 " }).activeBorder).toBe("#58a8e1");
    expect(resolveProps({ active_border: "" }).activeBorder).toBe("accent");
  });
  test("values and clamping", () => {
    const p = resolveProps({ glyph_position: "after", inactive_dim: 250, status_animation_ms: 5, status_glyphs: { working: ["a", "b"] }, status_colors: { idle: "#123456" } });
    expect(p).toMatchObject({ position: "after", dim: 100, animationMs: 16, colors: { idle: "#123456" } });
    expect(p.glyphs.working).toEqual(["a", "b"]);
    expect(resolveProps({ glyph_font: " Menlo " }).font).toBe("Menlo");
    expect(resolveProps({ glyph_font: 5 }).font).toBe("JetBrainsMono Nerd Font");
    expect(resolveProps({ glyph_position: "x", inactive_dim: "y" })).toMatchObject({ position: "before", dim: 0 });
  });
});

describe("colors", () => {
  test("blendHex", () => {
    expect(blendHex("#ff0000", "#000000", 0)).toBe("#ff0000");
    expect(blendHex("#ff0000", "#000000", 100)).toBe("#000000");
    expect(blendHex("#ff0000", "#000000", 50)).toBe("#800000");
    expect(blendHex("red", "#000000", 50)).toBe("red");
  });
  test("readableFg", () => {
    expect(readableFg("#ffff00", "#ffffff", "#000000")).toBe("#000000");
    expect(readableFg("#000080", "#ffffff", "#000000")).toBe("#ffffff");
  });
  test("tabLook", () => {
    const p = resolveProps({ inactive_dim: 50, status_colors: { working: "#ff0000" } });
    expect(tabLook(null, theme, p, true, "#000000")).toBeNull();
    expect(tabLook("working", theme, p, true, "#000000").bg).toBe("#ff0000");
    expect(tabLook("working", theme, p, false, "#000000").bg).toBe("#800000");
    expect(tabLook("blocked", theme, p, true, "#000000").bg).toBe("#ff0000");
    expect(tabLook("done", theme, p, true, "#000000").glyph).toEqual({ text: "●", frames: null });
  });
});

test("a fixed fg prop wins over the readable pick", () => {
  const theme = { foreground: "#ffffff", background: "#000000", working: "#fa7900" };
  expect(tabLook("working", theme, resolveProps({ fg: "#11111b" }), true, "#0e141b").fg).toBe("#11111b");
  expect(resolveProps({ fg: "nope" }).fg).toBeNull();
});
