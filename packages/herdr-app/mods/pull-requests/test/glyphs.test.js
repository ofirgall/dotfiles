import { test, expect } from "bun:test";
import { statusGlyphs, checkGlyph, hasChecks, GLYPHS } from "../glyphs.js";

const pr = (o) => ({ review: null, ci: "none", threads: { human: 0, bot: 0 }, conflict: false, queued: null, merged_at: null, checks: [], ci_counts: {}, ...o });

test("no signals, no glyphs", () => expect(statusGlyphs(pr({}))).toEqual([]));

test("order: conflict, review, threads, queued/merged, checks last", () => {
  const g = statusGlyphs(pr({
    conflict: true, review: "changes", threads: { human: 2, bot: 1 }, queued: "QUEUED", merged_at: "x", ci: "fail",
  }));
  expect(g.map((x) => x.color)).toEqual(["conflict", "changes", "human_threads", "bot_threads", "queued", "merged", "ci_fail"]);
  expect(g[2].text).toBe(GLYPHS.threads + "2");
  expect(g[3].text).toBe(GLYPHS.bot_threads + "1");
  expect(g[6]).toEqual({ text: GLYPHS.ci_fail, color: "ci_fail", bold: true });
});

test("review and ci variants", () => {
  expect(statusGlyphs(pr({ review: "approved" }))[0]).toEqual({ text: GLYPHS.approved, color: "approved", bold: false });
  expect(statusGlyphs(pr({ review: "required" }))[0].color).toBe("review");
  expect(statusGlyphs(pr({ ci: "pending" }))[0].color).toBe("ci_run");
  expect(statusGlyphs(pr({ ci: "pass" }))[0].text).toBe(GLYPHS.ci_pass);
});

test("check glyphs and hasChecks", () => {
  expect(checkGlyph("fail").bold).toBe(true);
  expect(checkGlyph("none")).toEqual({ text: GLYPHS.skipped, color: null, bold: false, dim: true });
  expect(hasChecks(pr({}))).toBe(false);
  expect(hasChecks(pr({ ci_counts: { pass: 1 } }))).toBe(true);
  expect(hasChecks(pr({ checks: [{ name: "a" }] }))).toBe(true);
});
