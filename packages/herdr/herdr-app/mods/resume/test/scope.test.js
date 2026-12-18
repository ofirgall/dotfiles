import { describe, expect, test } from "bun:test";
import { host, byId, texts, makeCx } from "./fake-host.js";
import { scopedSearch } from "../scope-search.js";

const S = (id, directory, timestamp, extra = {}) => ({ id, agent: "claude", title: `t-${id}`, directory, timestamp, message_count: 3, resume_command: ["claude", "--resume", id], ...extra });
const SESSIONS = [
  S("a", "/w/drift", "2026-12-01T10:00:00Z"),
  S("b", "/w/drift/.claude/worktrees/x", "2026-12-10T10:00:00Z"),
  S("c", "/w/.ez/drift/fix-login", "2026-06-01T10:00:00Z"), // older than 14 days: still found
  S("d", "/w/drift-tools", "2026-12-15T10:00:00Z"), // a `dir:drift` false hit
  S("e", "/w/other", "2026-12-16T10:00:00Z"),
];
const COMMON = { "/w/drift": "/w/drift/.git", "/w/drift/.claude/worktrees/x": "/w/drift/.git", "/w/.ez/drift/fix-login": "/w/drift/.git", "/w/drift-tools": "/w/drift-tools/.git", "/w/other": "/w/other/.git" };

// fr by directory substring (the dir: keyword), as the real one matches
const fakeFr = (calls = []) => async (args) => {
  calls.push(args);
  const q = args.filter((a) => !a.startsWith("--") && !/^\d+$/.test(a)).at(-1) ?? "";
  const dir = /dir:(\S+)/.exec(q)?.[1];
  const word = q.replace(/dir:\S+\s*/, "").trim();
  const hit = SESSIONS.filter((s) => (!dir || s.directory.includes(dir)) && (!word || s.title.includes(word) || s.id === word));
  return { code: 0, stdout: JSON.stringify({ sessions: hit, meta: { total: hit.length } }) };
};
const git = async (d) => COMMON[d] ?? null;
const scope = { repos: ["/w/drift"], names: ["drift"] };

describe("scopedSearch", () => {
  test("scoped: worktrees included, look-alike dropped, newest first, no date limit", async () => {
    const calls = [];
    const r = await scopedSearch({ run: fakeFr(calls), git, scope, text: "" });
    expect(r.sessions.map((s) => s.id)).toEqual(["b", "a", "c"]);
    expect(r.total).toBe(3);
    expect(calls[0].join(" ")).toContain("dir:drift");
    expect(calls[0].join(" ")).not.toContain("date:");
  });
  test("the typed text rides along with the dir: query", async () => {
    const calls = [];
    const r = await scopedSearch({ run: fakeFr(calls), git, scope, text: "t-a" });
    expect(calls[0].at(-1)).toBe("dir:drift t-a");
    expect(r.sessions.map((s) => s.id)).toEqual(["a"]);
  });
  test("a user group merges one search per repo by recency", async () => {
    const calls = [];
    const r = await scopedSearch({ run: fakeFr(calls), git, scope: { repos: ["/w/drift", "/w/other"], names: ["drift", "other"] }, text: "" });
    expect(calls.length).toBe(2);
    expect(r.sessions.map((s) => s.id)).toEqual(["e", "b", "a", "c"]);
  });
  test("more than 8 repos: the rest are reported as extra", async () => {
    const repos = Array.from({ length: 10 }, (_, i) => `/w/r${i}`);
    const calls = [];
    const r = await scopedSearch({ run: fakeFr(calls), git, scope: { repos, names: repos.map((x) => x.slice(3)) }, text: "" });
    expect(calls.length).toBe(8);
    expect(r.extra.repos).toEqual(["/w/r8", "/w/r9"]);
  });
  test("every query failing is an error", async () => {
    const r = await scopedSearch({ run: async () => ({ code: 2, stderr: "boom" }), git, scope, text: "" });
    expect(r.error).toBe("boom");
    expect(r.sessions).toEqual([]);
  });
  test("a folder that is gone falls back to the path rules", async () => {
    const r = await scopedSearch({ run: fakeFr(), git: async () => null, scope, text: "" });
    expect(r.sessions.map((s) => s.id)).toEqual(["b", "a", "c"]); // .claude/worktrees and .ez paths resolve to /w/drift without git; /w/drift-tools stays out
  });
});

// ---- the dialog

const { default: Resume } = await import("../main.js");

function open(p) {
  host.props = { overlay: "ov", ...p };
  host.execs = [];
  host.exec = async (cmd, args, opts) => {
    if (args?.[0] === "--version") return { code: 0, stdout: "fr 99.0.0" };
    if (cmd === "sh") return { code: 0, stdout: "/home/u\n" };
    if (cmd === "git") return COMMON[opts.cwd] ? { code: 0, stdout: COMMON[opts.cwd] } : { code: 128, stdout: "" };
    if (cmd === "fr" || cmd.endsWith("/fr")) return fakeFr()(args);
    return { code: 1, stdout: "" };
  };
  const cx = makeCx();
  const v = new Resume();
  v.init({}, cx);
  return { v, cx };
}
const settle = async (cx) => { for (let i = 0; i < 20; i++) await Promise.all(cx.spawned); };

describe("resume dialog scope", () => {
  test("scoped: chip with the names, results scoped, run on the card's machine", async () => {
    const { v, cx } = open({ scope: { repos: ["/w/drift", "/w/other"], names: ["drift", "other"] }, machine: "vps" });
    await settle(cx);
    expect(v.sessions.map((s) => s.id)).toEqual(["e", "b", "a", "c"]);
    const frCalls = host.execs.filter(([cmd, args]) => args[0] === "--json" && args.some((a) => a.startsWith("dir:")));
    expect(frCalls.length).toBeGreaterThanOrEqual(2);
    expect(frCalls.every(([, , opts]) => opts.on === "vps")).toBe(true);
    const tree = v.render();
    expect(texts(byId(tree, "res-scope")).join(" ")).toBe("drift, other ✕");
  });
  test("a chip shows +N for repos that are not searched", async () => {
    const repos = Array.from({ length: 10 }, (_, i) => `/w/r${i}`);
    const { v, cx } = open({ scope: { repos, names: repos.map((x) => x.slice(3)) } });
    expect(v.scopeLabel()).toBe("r0, r1, r2, r3, r4, r5, r6, r7 +2");
  });
  test("× removes the chip and searches everything again", async () => {
    const { v, cx } = open({ scope: scope });
    await settle(cx);
    expect(v.sessions.map((s) => s.id)).toEqual(["b", "a", "c"]);
    byId(v.render(), "res-scope-x").$on.on_click({}, cx);
    await settle(cx);
    expect(v.scope).toBeNull();
    expect(byId(v.render(), "res-scope")).toBeUndefined();
    expect(v.sessions.map((s) => s.id).sort()).toEqual(["a", "b", "c", "d", "e"]);
  });
  test("backspace in an empty box removes it; with text it does not", async () => {
    const { v, cx } = open({ scope });
    await settle(cx);
    const keys = byId(v.render(), "resume").$on.on_key_down;
    v.text = "abc";
    keys({ key: "backspace", modifiers: {} }, cx);
    expect(v.scope).not.toBeNull();
    v.text = "";
    keys({ key: "backspace", modifiers: {} }, cx);
    expect(v.scope).toBeNull();
  });
  test("unscoped behaves as today: plain query, no chip, no dir:", async () => {
    const { v, cx } = open({});
    await settle(cx);
    expect(v.scope).toBeNull();
    expect(byId(v.render(), "res-scope")).toBeUndefined();
    const searches = host.execs.filter(([, args]) => args[0] === "--json" && args.includes("--limit"));
    expect(searches.some(([, args]) => args.some((a) => String(a).startsWith("dir:")))).toBe(false);
    expect(searches.every(([, , opts]) => !opts.on)).toBe(true);
  });
});
