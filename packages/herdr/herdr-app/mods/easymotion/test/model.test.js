import { test, expect } from "bun:test";
import {
  ALPHABET, assignLabels, orderTargets, rankTargets, match, split, jumpCommand, paneOrder, nextTyped, tabArea, paneRects,
} from "../model.js";

const keys = (n) => Array.from({ length: n }, (_, i) => `pane:p${i}`);

test("alphabet is leap's default label order", () => {
  expect(ALPHABET).toBe("sfnjklhodweimbuyvrgtaqpcxz");
  expect(new Set(ALPHABET).size).toBe(26);
});

test("few targets get single letters in leap order", () => {
  const l = assignLabels(keys(12));
  expect(Object.values(l).join(" ")).toBe("s f n j k l h o d w e i");
});

test("26 targets all get single letters", () => {
  const v = Object.values(assignLabels(keys(26)));
  expect(v.every((x) => x.length === 1)).toBe(true);
  expect(v.join("")).toBe(ALPHABET);
});

test("more than 26: two letters spread over the best sqrt(n) letters, most comfortable first", () => {
  const v = Object.values(assignLabels(keys(34)));
  expect(v.length).toBe(34);
  expect(v.every((x) => x.length === 2)).toBe(true);
  expect(v.slice(0, 6)).toEqual(["ss", "sf", "fs", "sn", "ff", "ns"]);
  expect(new Set(v.join(""))).toEqual(new Set("sfnjkl")); // 34 targets: home row only
  expect(new Set(v.map((x) => x[0])).size).toBe(6);
  expect(new Set(v).size).toBe(34);
  for (const a of v) for (const b of v) if (a !== b) expect(b.startsWith(a)).toBe(false);
});

test("27 targets use the best 6 letters, 676 use all", () => {
  expect(new Set(Object.values(assignLabels(keys(27))).join(""))).toEqual(new Set("sfnjkl"));
  expect(Object.keys(assignLabels(keys(676))).length).toBe(676);
});

test("same keys twice give same labels", () => {
  expect(assignLabels(keys(40))).toEqual(assignLabels(keys(40)));
});

test("700 keys label 676", () => {
  const l = assignLabels(keys(700));
  expect(Object.keys(l).length).toBe(676);
  expect(l["pane:p676"]).toBeUndefined();
});

test("rankTargets: panes by distance from focus, then sidebar and tabs by distance from current", () => {
  const out = rankTargets({
    panes: [
      { key: "pane:a", cx: 100, cy: 100 },
      { key: "pane:b", cx: 900, cy: 100 },
      { key: "pane:c", cx: 200, cy: 150 },
    ],
    tabs: ["tab:1", "tab:2", "tab:3", "tab:4"],
    sidebar: ["space:s1", "agent:t1", "space:s2", "agent:t2", "agent:t3", "space:s3"],
    focus: { space: "s2", tab: "3", pane: "a", terminal: "t2" },
  });
  expect(out).toEqual([
    "pane:c", "pane:b", "pane:a",
    "space:s2", "agent:t3", "agent:t1", "space:s3", "space:s1", "agent:t2",
    "tab:2", "tab:4", "tab:1", "tab:3",
  ]);
});

test("rankTargets: current tab last, dedupes an agent in sidebar and tabs", () => {
  const out = rankTargets({
    panes: [],
    tabs: ["tab:1", "tab:2", "agent:t9"],
    sidebar: ["space:s1", "agent:t9"],
    focus: { space: "s1", tab: "2" },
  });
  expect(out).toEqual(["agent:t9", "space:s1", "tab:1", "tab:2"]);
});

test("rankTargets tolerates no focus", () => {
  expect(rankTargets({ sidebar: ["space:s1"], tabs: null, panes: null, focus: null })).toEqual(["space:s1"]);
});

test("orderTargets dedupes agent shown in sidebar and tabs", () => {
  const out = orderTargets({
    sidebar: ["space:s1", "agent:t1", "agent:t2"],
    tabs: ["tab:a", "agent:t1", "tab:b"],
    panes: ["pane:p1", "pane:p1", "pane:p2"],
  });
  expect(out).toEqual(["space:s1", "agent:t1", "agent:t2", "tab:a", "tab:b", "pane:p1", "pane:p2"]);
});

test("orderTargets tolerates missing lists", () => {
  expect(orderTargets({ sidebar: null, panes: ["pane:1"] })).toEqual(["pane:1"]);
});

test("match narrows by prefix", () => {
  const l = assignLabels(keys(40));
  const all = match(l, "");
  expect(all.matching.length).toBe(40);
  expect(all.done).toBeNull();
  expect(all.dead).toBe(false);
  const f = match(l, "f");
  expect(f.matching.length).toBeGreaterThan(4);
  expect(f.matching.every((k) => l[k][0] === "f")).toBe(true);
  expect(f.done).toBeNull();
  expect(f.dead).toBe(false);
});

test("match dead key", () => {
  const l = assignLabels(keys(40));
  expect(match(l, "fs").dead).toBe(false);
  expect(match(l, "z")).toEqual({ matching: [], done: null, dead: true });
  expect(match(l, "fz").dead).toBe(true);
  expect(match(assignLabels(keys(3)), "z").dead).toBe(true);
});

test("match done on full label", () => {
  const l = assignLabels(keys(40));
  const r = match(l, "ff");
  expect(r.done).toBe("pane:p4");
  expect(r.matching).toEqual(["pane:p4"]);
  const single = match(assignLabels(keys(3)), "f");
  expect(single.done).toBe("pane:p1");
});

test("backspace via nextTyped re-widens match", () => {
  const l = assignLabels(keys(40));
  let st = nextTyped("", "f");
  expect(st).toEqual({ typed: "f", action: "type" });
  st = nextTyped(st.typed, "backspace");
  expect(st).toEqual({ typed: "", action: "back" });
  expect(match(l, st.typed).matching.length).toBe(40);
  expect(nextTyped("", "backspace").typed).toBe("");
});

test("nextTyped cancel, ignore, uppercase", () => {
  expect(nextTyped("a", "escape")).toEqual({ typed: "a", action: "cancel" });
  expect(nextTyped("a", "enter")).toEqual({ typed: "a", action: "ignore" });
  expect(nextTyped("a", "1")).toEqual({ typed: "a", action: "ignore" });
  expect(nextTyped("a", "S")).toEqual({ typed: "as", action: "type" });
});

test("split typed and rest", () => {
  expect(split("sd", "s")).toEqual({ typed: "s", rest: "d" });
  expect(split("sd", "sd")).toEqual({ typed: "sd", rest: "" });
  expect(split("sd", "")).toEqual({ typed: "", rest: "sd" });
  expect(split("sd", "a")).toEqual({ typed: "", rest: "sd" });
});

test("jumpCommand for all kinds", () => {
  expect(jumpCommand("space:s1")).toEqual(["space.select", { id: "s1" }]);
  expect(jumpCommand("tab:t1")).toEqual(["tab.select", { id: "t1" }]);
  expect(jumpCommand("pane:p1")).toEqual(["pane.focus", { pane: "p1" }]);
  expect(jumpCommand("agent:t7")).toEqual(["agent.focus", { terminal: "t7" }]);
  expect(jumpCommand("agent:vps/t7")).toEqual(["agent.focus", { terminal: "vps/t7" }]);
  expect(jumpCommand("pane:a:b:c")).toEqual(["pane.focus", { pane: "a:b:c" }]);
  expect(jumpCommand("bogus:1")).toBeNull();
  expect(jumpCommand("nocolon")).toBeNull();
});

test("paneOrder: one left, two stacked right", () => {
  const rects = [
    { pane: "br", x: 100, y: 50, w: 100, h: 50 },
    { pane: "left", x: 0, y: 0, w: 100, h: 100 },
    { pane: "tr", x: 100, y: 0, w: 100, h: 50 },
  ];
  expect(paneOrder(rects)).toEqual(["left", "tr", "br"]);
});

test("paneOrder: same-row tolerance sorts by x", () => {
  const rects = [
    { pane: "b", x: 100, y: 0, w: 100, h: 50 },
    { pane: "a", x: 0, y: 3, w: 100, h: 50 },
    { pane: "c", x: 0, y: 60, w: 200, h: 50 },
  ];
  expect(paneOrder(rects)).toEqual(["a", "b", "c"]);
});

// --- paneRects ---
const ofirLayout = (sidebarHidden = false) => ({
  id: "root", type: "row", divider: { width: 1 },
  children: [
    { id: "sidebar", type: "column", size: { px: 268 }, hidden: sidebarHidden, children: [] },
    { id: "work", type: "column", children: [
      { id: "work-body", type: "row", gap: 0, children: [
        { id: "main", type: "block", content: { tab: "active", pane: { gap: 2 } } },
        { id: "panel", type: "column", size: { px: 368 }, hidden: true, children: [] },
      ] },
      { id: "tab-status", type: "block", size: { px: 36 }, content: { mod: "tab-status" } },
      { id: "copy-mode", type: "block", size: { px: 0 }, content: { mod: "copy-mode" } },
    ] },
  ],
});
const VP = { width: 1512, height: 949 };
const P = (id, kw = {}) => ({ id, kind: "pane", weight: 1, ...kw });
const tl = (root, extra = {}) => ({ root, zoomed: null, group: null, outer: null, focused: null, target: null, ...extra });
const three = () => ({
  id: "r", kind: "row", weight: 1, children: [
    P("a", { weight: 0.5 }),
    { id: "c", kind: "column", weight: 0.5, children: [P("b"), P("c2")] },
  ],
});
const center = (r) => [r.x + r.w / 2, r.y + r.h / 2];
const near = (a, b, d = 3) => expect(Math.abs(a - b)).toBeLessThanOrEqual(d);

test("tabArea: measured case at zoom 1.1", () => {
  const a = tabArea(ofirLayout(), VP, 1.1);
  near(a.x, 295.8, 0.5); near(a.y, 0, 0.5); near(a.w, 1216.2, 0.5); near(a.h, 909.4, 0.5);
  expect(a.gap).toBe(2);
});

test("paneRects: measured centers at zoom 1.1", () => {
  const { rects } = paneRects({ layout: ofirLayout(), viewport: VP, zoom: 1.1, tabLayout: tl(three()), panes: [] });
  expect(rects.map((r) => r.pane)).toEqual(["a", "b", "c2"]);
  const want = [[599.3, 454.7], [1208.5, 226.8], [1208.5, 682.6]];
  rects.forEach((r, i) => { const [x, y] = center(r); near(x, want[i][0]); near(y, want[i][1]); });
});

test("paneRects: hidden sidebar gives the area the left edge", () => {
  const a = tabArea(ofirLayout(true), VP, 1);
  expect(a.x).toBe(0);
  expect(a.w).toBe(1512);
  expect(a.h).toBe(949 - 36);
});

test("paneRects: minimized pane leaves its siblings the room", () => {
  const { rects } = paneRects({
    layout: ofirLayout(), viewport: VP, zoom: 1, tabLayout: tl(three()),
    panes: [{ pane: "c2", minimized: true }],
  });
  expect(rects.map((r) => r.pane)).toEqual(["a", "b"]);
  const b = rects[1];
  near(b.h, 913, 0.01);
});

test("paneRects: a column emptied by minimizing collapses", () => {
  const { rects } = paneRects({
    layout: ofirLayout(), viewport: VP, zoom: 1, tabLayout: tl(three()),
    panes: [{ pane: "b", minimized: true }, { pane: "c2", minimized: true }],
  });
  expect(rects.length).toBe(1);
  near(rects[0].w, 1512 - 268 - 1, 0.01);
});

test("paneRects: a zoomed pane fills the area", () => {
  const { area, rects } = paneRects({ layout: ofirLayout(), viewport: VP, zoom: 1.1, tabLayout: tl(three(), { zoomed: "b" }), panes: [] });
  expect(rects).toEqual([{ pane: "b", x: area.x, y: area.y, w: area.w, h: area.h }]);
});

test("paneRects: a zoom group splits the area among its panes only", () => {
  const { area, rects } = paneRects({ layout: ofirLayout(), viewport: VP, zoom: 1, tabLayout: tl(three(), { zoomed: "c" }), panes: [] });
  expect(rects.map((r) => r.pane)).toEqual(["b", "c2"]);
  near(rects[0].w, area.w, 0.01);
  near(rects[0].h, (area.h - 2) / 2, 0.01);
});

test("paneRects: null without an active tab block or tab layout", () => {
  expect(paneRects({ layout: { id: "x", type: "row", children: [] }, viewport: VP, zoom: 1, tabLayout: tl(three()) })).toBeNull();
  expect(paneRects({ layout: ofirLayout(), viewport: VP, zoom: 1, tabLayout: null })).toBeNull();
});
