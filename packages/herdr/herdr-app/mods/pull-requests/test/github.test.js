import { test, expect } from "bun:test";
import {
  searchQuery, mergedQuery, mergedSince, mergedWindowHours, buildSearches, listDocument, detailDocument, ghArgs,
  parse, parseDetails, detailRequests, applyDetail, isRateLimit, rateFrom, rateFromRest,
} from "../github.js";

const node = (number, created) => ({
  number, title: " PR " + number + " ", url: "https://github.com/o/r/pull/" + number, isDraft: false,
  createdAt: created, updatedAt: "2026-01-05T00:00:00Z", mergeable: "MERGEABLE", headRefName: "branch-" + number,
  headRefOid: "abc", reviewDecision: null, author: { login: "me" }, mergeQueueEntry: null,
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS", contexts: { checkRunCountsByState: [{ state: "SUCCESS", count: 2 }] } } } }] },
});
const searches = [
  { slug: "o/r", kind: "open", query: "q1", first: 25 },
  { slug: "o/a", kind: "open", query: "q2", first: 25 },
  { slug: "o/r", kind: "merged", query: "q3", first: 10 },
];

test("queries", () => {
  expect(searchQuery("o/r", "@me")).toBe("repo:o/r is:pr is:open author:@me archived:false");
  expect(mergedQuery("o/r", "me", "2026-01-01T00:00:00Z"))
    .toBe("repo:o/r is:pr is:merged author:me merged:>=2026-01-01T00:00:00Z archived:false sort:updated-desc");
  expect(mergedSince(5, Date.UTC(2026, 10, 24, 8, 55, 54, 321))).toBe("2026-11-24T03:55:54Z");
  expect(mergedSince(0, 1)).toBeNull();
});

test("buildSearches: open per repo then merged", () => {
  const s = buildSearches(["o/r", "o/a"], "me", "S");
  expect(s.map((x) => x.kind + ":" + x.slug)).toEqual(["open:o/r", "open:o/a", "merged:o/r", "merged:o/a"]);
  expect(s[0].first).toBe(25);
  expect(s[2].first).toBe(30);
  expect(buildSearches(["o/r"], "me", null)).toHaveLength(1);
});

test("the listing aliases one search per entry and defines only used fragments", () => {
  const doc = listDocument(searches);
  expect(doc).toContain("viewer { login }");
  expect(doc).toContain('r0: search(query: "q1", type: ISSUE, first: 25) { nodes { ...Summary } }');
  expect(doc).toContain('r2: search(query: "q3", type: ISSUE, first: 10) { nodes { ...Merged } }');
  expect(doc).toContain("fragment Summary on PullRequest");
  expect(doc).toContain("fragment Merged on PullRequest");
  const open = listDocument([searches[0]]);
  expect(open).not.toContain("fragment Merged");
  expect(listDocument([searches[2]])).not.toContain("fragment Summary");
  expect(listDocument([{ ...searches[0], query: 'a"b' }])).toContain('"a\\"b"');
  expect(ghArgs("X")).toEqual(["api", "graphql", "-f", "query=X"]);
});

test("the details document groups PRs by repository", () => {
  const doc = detailDocument([{ slug: "o/web", number: 7 }, { slug: "o/api", number: 1 }, { slug: "o/web", number: 9 }]);
  expect(doc).toContain('d0: repository(owner: "o", name: "web") { p7: pullRequest(number: 7) { ...Detail } p9: pullRequest(number: 9) { ...Detail } }');
  expect(doc).toContain('d1: repository(owner: "o", name: "api") { p1: pullRequest(number: 1) { ...Detail } }');
  expect(doc).toContain("reviewThreads(first: 30)");
  expect(doc).toContain("fragment Detail on PullRequest");
  expect(doc).toContain("body additions deletions changedFiles");
  expect(doc).toContain("latestReviews(first: 20) { nodes { author { login } state } }");
  expect(doc).toContain("reviewRequests(first: 10) { totalCount nodes { requestedReviewer {");
  expect(doc).toContain("... on Team { name }");
  expect(doc).toContain("nodes { isResolved path comments(first: 1) { totalCount nodes { body createdAt url author");
});

test("listings parse into ordered PRs per repo in the doc shape", () => {
  const conflicted = node(7, "2026-01-02T00:00:00Z");
  Object.assign(conflicted, {
    mergeable: "CONFLICTING", isDraft: true, mergeQueueEntry: { state: "QUEUED" },
    commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE", contexts: { checkRunCountsByState: [
      { state: "SUCCESS", count: 3 }, { state: "FAILURE", count: 1 }, { state: "SKIPPED", count: 2 } ] } } } }] },
  });
  const approved = { ...node(3, "2026-01-01T00:00:00Z"), reviewDecision: "APPROVED" };
  const merged = (n, at) => ({ number: n, title: "t", url: "u", merged: true, mergedAt: at, headRefName: "b", author: { login: "me" } });
  const value = { data: {
    viewer: { login: "me" }, rateLimit: { cost: 1, remaining: 4000, resetAt: "2026-11-24T09:26:34Z" },
    r0: { nodes: [conflicted, approved, {}] }, r1: { nodes: [] },
    r2: { nodes: [merged(4, "2026-11-17T02:00:00Z"), merged(9, "2026-11-17T01:00:00Z")] },
  } };
  const p = parse(value, searches);
  expect(p.viewer).toBe("me");
  expect(p.rate).toEqual({ remaining: 4000, reset_at: Date.UTC(2026, 10, 24, 9, 26, 34) });
  const r = p.repos["o/r"];
  expect(r.open.map((x) => x.number)).toEqual([3, 7]);
  expect(r.open[0]).toMatchObject({ title: "PR 3", branch: "branch-3", review: "approved", ci: "pass", author: "me", merged_at: null, queued: null });
  expect(r.open[1]).toMatchObject({ draft: true, conflict: true, queued: "QUEUED", ci: "fail" });
  expect(r.open[1].ci_counts).toEqual({ pass: 3, fail: 1, pending: 0, skipped: 2 });
  expect(r.merged.map((x) => x.number)).toEqual([9, 4]);
  expect(r.merged[0]).toMatchObject({ merged_at: "2026-11-17T01:00:00Z", conflict: false, review: null, ci: "none" });
  expect(r.error).toBeNull();
  expect(p.repos["o/a"]).toEqual({ open: [], merged: [], error: null });
});

test("missing searches report the first error and clear that repo", () => {
  const value = { data: { r0: { nodes: [node(1, "a")] } }, errors: [{ message: "Could not resolve to a Repository\nmore" }] };
  const p = parse(value, searches.slice(0, 2));
  expect(p.repos["o/r"].error).toBeNull();
  expect(p.repos["o/a"].error).toBe("Could not resolve to a Repository");
  expect(parse({}, [searches[0]]).repos["o/r"].error).toBe("no search result");
  expect(parse({}, [searches[0]]).rate).toBeNull();
});

test("the fingerprint follows activity, head and check progress, not the title", () => {
  const fp = (n) => parse({ data: { r0: { nodes: [n] } } }, [searches[0]]).fingerprints["o/r#" + n.number];
  const base = node(1, "a");
  const same = fp(base);
  expect(fp({ ...base, title: "renamed" })).toBe(same);
  expect(fp({ ...base, updatedAt: "2026-02-01T00:00:00Z" })).not.toBe(same);
  expect(fp({ ...base, headRefOid: "def" })).not.toBe(same);
  expect(fp({ ...base, commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING", contexts: { checkRunCountsByState: [{ state: "IN_PROGRESS", count: 1 }] } } } }] } })).not.toBe(same);
});

const detailNode = () => ({
  reviewRequests: { totalCount: 1 },
  latestOpinionatedReviews: { nodes: [{ state: "APPROVED" }, { state: "CHANGES_REQUESTED" }] },
  reviewThreads: { nodes: [
    { isResolved: false, comments: { nodes: [{ author: { __typename: "User", login: "reviewer" } }] } },
    { isResolved: false, comments: { nodes: [{ author: { __typename: "Bot", login: "coderabbit" } }] } },
    { isResolved: false, comments: { nodes: [{ author: { __typename: "User", login: "me" } }] } },
    { isResolved: true, comments: { nodes: [{ author: { __typename: "User", login: "reviewer" } }] } },
  ] },
  commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [
    { __typename: "CheckRun", name: "zeta", conclusion: null, status: "IN_PROGRESS", detailsUrl: "u1" },
    { __typename: "CheckRun", name: "lint", conclusion: "FAILURE", status: "COMPLETED", detailsUrl: "u2" },
    { __typename: "CheckRun", name: "build", conclusion: "SUCCESS", status: "COMPLETED" },
    { __typename: "CheckRun", name: "skip", conclusion: "SKIPPED", status: "COMPLETED" },
    { __typename: "StatusContext", context: "ci/x", state: "ERROR", targetUrl: "u3" },
    { __typename: "StatusContext", context: "ci/y", state: "PENDING" },
  ] } } } }] },
});

test("details: threads skip the viewer, checks list failing then running", () => {
  const reqs = [{ slug: "o/r", number: 5, fingerprint: "f5" }, { slug: "o/r", number: 6, fingerprint: "f6" }];
  const out = parseDetails({ data: { d0: { p5: detailNode() } }, errors: [{ message: "nope" }] }, reqs, "me");
  const d = out[0].detail;
  expect(d.fingerprint).toBe("f5");
  expect(d.threads).toEqual({ human: 1, bot: 1 });
  expect(d.review).toBe("changes");
  expect(d.checks).toEqual([
    { name: "ci/x", state: "fail", url: "u3" },
    { name: "lint", state: "fail", url: "u2" },
    { name: "ci/y", state: "pending", url: null },
    { name: "zeta", state: "pending", url: "u1" },
  ]);
  expect(out[1]).toEqual({ error: "nope" });
});

test("derived review: approved, required, none", () => {
  const rev = (n) => parseDetails({ data: { d0: { p1: n } } }, [{ slug: "o/r", number: 1, fingerprint: "" }], "")[0].detail.review;
  const n = detailNode();
  n.latestOpinionatedReviews = { nodes: [{ state: "APPROVED" }] };
  expect(rev(n)).toBe("approved");
  n.latestOpinionatedReviews = { nodes: [] };
  expect(rev(n)).toBe("required");
  n.reviewRequests = { totalCount: 0 };
  expect(rev(n)).toBeNull();
});

test("applyDetail: the decision wins over the derived review", () => {
  const detail = parseDetails({ data: { d0: { p1: detailNode() } } }, [{ slug: "o/r", number: 1, fingerprint: "f" }], "me")[0].detail;
  const decided = applyDetail({ review: "approved", threads: { human: 0, bot: 0 }, checks: [] }, detail);
  expect(decided.review).toBe("approved");
  expect(decided.threads).toEqual({ human: 1, bot: 1 });
  expect(decided.checks).toHaveLength(4);
  expect(applyDetail({ review: null }, detail).review).toBe("changes");
  expect(applyDetail({ review: null }, null).review).toBeNull();
});

const detailOf = (node, viewer = "me") =>
  parseDetails({ data: { d0: { p1: node } } }, [{ slug: "o/r", number: 1, fingerprint: "f" }], viewer)[0].detail;
const thread = (login, createdAt, body, type = "User") =>
  ({ isResolved: false, path: "src/a.js", comments: { totalCount: 2, nodes: [{ body, createdAt, url: "u/" + body, author: { __typename: type, login } }] } });

test("details: stats, body, reviewers and requested reviewers", () => {
  const n = detailNode();
  n.body = "  hello  ";
  n.additions = 10; n.deletions = 3; n.changedFiles = 2;
  n.latestReviews = { nodes: [
    { author: { login: "a" }, state: "APPROVED" }, { author: { login: "b" }, state: "CHANGES_REQUESTED" },
    { author: { login: "c" }, state: "COMMENTED" }, { author: { login: "d" }, state: "DISMISSED" },
    { author: null, state: "APPROVED" },
  ] };
  n.reviewRequests = { totalCount: 3, nodes: [
    { requestedReviewer: { login: "u" } }, { requestedReviewer: { name: "team" } }, { requestedReviewer: {} }, { requestedReviewer: null },
  ] };
  const d = detailOf(n);
  expect(d.body).toBe("hello");
  expect([d.additions, d.deletions, d.files]).toEqual([10, 3, 2]);
  expect(d.reviewers).toEqual([
    { login: "a", state: "approved" }, { login: "b", state: "changes" },
    { login: "c", state: "commented" }, { login: "d", state: "dismissed" },
  ]);
  expect(d.requested).toEqual(["u", "team"]);
});

test("details: long body and thread comments are cut", () => {
  const n = detailNode();
  n.body = "x".repeat(900);
  n.reviewThreads = { nodes: [thread("rev", "2024-01-01T00:00:00Z", "y".repeat(500))] };
  const d = detailOf(n);
  expect(d.body).toHaveLength(800);
  expect(d.unresolved[0].body).toHaveLength(400);
});

test("details: unresolved threads by their opener, skipping the viewer and resolved ones", () => {
  const n = detailNode();
  n.reviewThreads = { nodes: [
    thread("bob", "2024-01-01T00:00:00Z", "first"),
    thread("me", "2024-05-01T00:00:00Z", "mine"),
    thread("cursor", "2024-06-01T00:00:00Z", "beep", "Bot"),
    { isResolved: true, comments: { nodes: [{ body: "done", createdAt: "2024-07-01T00:00:00Z", author: { __typename: "User", login: "r" } }] } },
  ] };
  const d = detailOf(n);
  expect(d.threads).toEqual({ human: 1, bot: 1 });
  expect(d.unresolved).toEqual([
    { author: "bob", bot: false, at: "2024-01-01T00:00:00Z", body: "first", path: "src/a.js", url: "u/first", replies: 1 },
    { author: "cursor", bot: true, at: "2024-06-01T00:00:00Z", body: "beep", path: "src/a.js", url: "u/beep", replies: 1 },
  ]);
});

test("details: a thread the PR's author answered last counts as resolved", () => {
  const n = detailNode();
  n.author = { login: "owner" };
  const answered = thread("bob", "2024-01-01T00:00:00Z", "why?");
  answered.latest = { nodes: [{ author: { login: "owner" } }] };
  const open = thread("bob", "2024-01-02T00:00:00Z", "and this?");
  open.latest = { nodes: [{ author: { login: "bob" } }] };
  n.reviewThreads = { nodes: [answered, open] };
  const d = detailOf(n);
  expect(d.threads).toEqual({ human: 1, bot: 0 });
  expect(d.unresolved.map((u) => u.body)).toEqual(["and this?"]);
});

test("applyDetail copies the card fields; an old-shape detail leaves them absent", () => {
  const n = detailNode();
  n.body = "b"; n.additions = 1; n.deletions = 2; n.changedFiles = 3;
  n.reviewThreads = { nodes: [thread("rev", "2024-01-01T00:00:00Z", "hi")] };
  const pr = applyDetail({ review: null }, detailOf(n));
  expect(pr).toMatchObject({ body: "b", additions: 1, deletions: 2, files: 3, reviewers: [], requested: [] });
  expect(pr.unresolved).toMatchObject([{ author: "rev", body: "hi" }]);
  const old = { fingerprint: "f", review: "approved", threads: { human: 0, bot: 0 }, checks: [] };
  const bare = applyDetail({ review: null }, old);
  expect(bare.review).toBe("approved");
  expect("body" in bare).toBe(false);
  expect(bare.unresolved).toBeUndefined();
});

test("only changed PRs need details unless full", () => {
  const p = parse({ data: { r0: { nodes: [node(7, "a")] }, r1: { nodes: [] } } }, searches.slice(0, 2));
  const fp = p.fingerprints["o/r#7"];
  expect(detailRequests(p.repos, p.fingerprints, { "o/r#7": { fingerprint: fp } }, false)).toEqual([]);
  expect(detailRequests(p.repos, p.fingerprints, { "o/r#7": { fingerprint: "old" } }, false)).toEqual([{ slug: "o/r", number: 7, fingerprint: fp }]);
  expect(detailRequests(p.repos, p.fingerprints, {}, false)).toHaveLength(1);
  expect(detailRequests(p.repos, p.fingerprints, { "o/r#7": { fingerprint: fp } }, true)).toHaveLength(1);
});

test("rate limit errors and windows", () => {
  expect(isRateLimit("gh: API rate limit already exceeded for user ID 256115739.")).toBe(true);
  expect(isRateLimit(new Error("You have exceeded a secondary rate limit"))).toBe(true);
  expect(isRateLimit("abuse detection mechanism")).toBe(true);
  expect(isRateLimit("gh: Could not resolve to a Repository")).toBe(false);
  expect(rateFromRest({ resources: { graphql: { limit: 5000, remaining: 0, reset: 1795512394 } } }))
    .toEqual({ remaining: 0, reset_at: 1795512394000 });
  expect(rateFromRest({})).toBeNull();
  expect(rateFrom({ data: {} })).toBeNull();
});

// Shape captured from one real poll of a public repo (ids trimmed).
test("recorded real listing and details parse", () => {
  const listing = { data: { viewer: { login: "someone" }, rateLimit: { cost: 1, remaining: 4827, resetAt: "2026-11-29T22:54:11Z" },
    r0: { nodes: [{ number: 2854, title: "feat: refresh", url: "https://github.com/herdrdev/herdr/pull/2854", isDraft: false,
      createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-22T15:03:57Z", mergeable: "CONFLICTING", headRefName: "issue/2448",
      headRefOid: "3def", reviewDecision: "REVIEW_REQUIRED", author: { login: "ogulcancelik" }, mergeQueueEntry: null,
      commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS", contexts: { checkRunCountsByState: [{ state: "SUCCESS", count: 8 }], statusContextCountsByState: [] } } } }] } }] } } };
  const p = parse(listing, [{ slug: "herdrdev/herdr", kind: "open" }]);
  expect(p.repos["herdrdev/herdr"].open[0]).toMatchObject({ number: 2854, conflict: true, review: "required", ci: "pass", author: "ogulcancelik" });
});

test("merged window: the longer of merged_hours and space_merged_days", () => {
  expect(mergedWindowHours({})).toBe(14 * 24);
  expect(mergedWindowHours({ merged_hours: 5, space_merged_days: 0 })).toBe(5);
  expect(mergedWindowHours({ merged_hours: 500, space_merged_days: 14 })).toBe(500);
  expect(mergedWindowHours({ merged_hours: 0, space_merged_days: 0 })).toBe(0);
});
