// GraphQL documents and response mapping for `gh api graphql`. Pure; ported
// from the fork's src/app/pull_requests/github.rs. A poll runs in two tiers:
// one cheap listing of every repo (with a per-PR fingerprint), then a details
// document only for open PRs whose fingerprint changed (or all on a full
// refresh). Review threads and check names live in the details.

export const MAX_OPEN = 25;
export const MAX_MERGED = 30;
export const MAX_REVIEW_THREADS = 30;
export const MAX_DETAILS_PER_DOCUMENT = 40;
export const MAX_ERROR_CHARS = 200;

export function isRateLimit(err) {
  const text = String(err && err.message !== undefined ? err.message : err).toLowerCase();
  return text.includes("rate limit") || text.includes("abuse detection");
}

export function searchQuery(slug, user) {
  return "repo:" + slug + " is:pr is:open author:" + user + " archived:false";
}

export function mergedQuery(slug, user, since) {
  return "repo:" + slug + " is:pr is:merged author:" + user + " merged:>=" + since + " archived:false sort:updated-desc";
}

// Hours of merged PRs a poll fetches: the panel's `merged_hours`, or the longer
// `space_merged_days` the tree-sidebar uses to mark spaces whose branch merged.
export function mergedWindowHours(props) {
  const hours = Number(props && props.merged_hours);
  const days = Number(props && props.space_merged_days);
  return Math.max(Number.isFinite(hours) && hours >= 0 ? hours : 5, Number.isFinite(days) && days >= 0 ? days * 24 : 14 * 24);
}

// "YYYY-MM-DDTHH:MM:SSZ" `hours` before `now` (epoch ms), or null when 0.
export function mergedSince(hours, now) {
  if (!(hours > 0)) return null;
  return new Date(now - hours * 3600000).toISOString().slice(0, 19) + "Z";
}

// Searches for a poll: open ones first, then merged ones (when `since`).
// Returns [{ slug, kind: "open"|"merged", query, first }].
export function buildSearches(slugs, user, since) {
  const out = slugs.map((slug) => ({ slug, kind: "open", query: searchQuery(slug, user), first: MAX_OPEN }));
  if (since) {
    for (const slug of slugs) {
      out.push({ slug, kind: "merged", query: mergedQuery(slug, user, since), first: MAX_MERGED });
    }
  }
  return out;
}

// A JSON string literal is a valid GraphQL string literal.
const lit = (s) => JSON.stringify(String(s));

const SUMMARY_FRAGMENT = `fragment Summary on PullRequest {
  number title url isDraft createdAt updatedAt mergeable headRefName headRefOid reviewDecision
  author { login }
  mergeQueueEntry { state }
  commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 1) {
    checkRunCountsByState { state count }
    statusContextCountsByState { state count }
  } } } } }
}
`;
const MERGED_FRAGMENT =
  "fragment Merged on PullRequest { number title url merged mergedAt headRefName author { login } }\n";

// The listing document: each search aliased r0, r1, ... with viewer and rate
// limit. `searches` is [{ query, first, kind }]. Only used fragments are
// defined (GitHub rejects unused ones).
export function listDocument(searches) {
  let doc = "query {\n  viewer { login }\n  rateLimit { cost remaining resetAt }\n";
  searches.forEach((s, i) => {
    const fragment = s.kind === "merged" ? "Merged" : "Summary";
    doc += "  r" + i + ": search(query: " + lit(s.query) + ", type: ISSUE, first: " + s.first +
      ") { nodes { ..." + fragment + " } }\n";
  });
  doc += "}\n";
  if (searches.some((s) => s.kind !== "merged")) doc += SUMMARY_FRAGMENT;
  if (searches.some((s) => s.kind === "merged")) doc += MERGED_FRAGMENT;
  return doc;
}

// Index of each request's repository alias: requests of one repo share one.
function detailAliases(requests) {
  const repos = [];
  return requests.map((r) => {
    let i = repos.indexOf(r.slug);
    if (i < 0) {
      repos.push(r.slug);
      i = repos.length - 1;
    }
    return i;
  });
}

// The details document for requests [{ slug, number }]: repos aliased d0..,
// each PR p<number>.
export function detailDocument(requests) {
  const aliases = detailAliases(requests);
  let doc = "query {\n  rateLimit { cost remaining resetAt }\n";
  const count = aliases.length ? Math.max(...aliases) + 1 : 0;
  for (let alias = 0; alias < count; alias++) {
    const first = requests[aliases.indexOf(alias)];
    const [owner, name] = first.slug.split("/");
    doc += "  d" + alias + ": repository(owner: " + lit(owner) + ", name: " + lit(name) + ") {";
    requests.forEach((r, i) => {
      if (aliases[i] === alias) doc += " p" + r.number + ": pullRequest(number: " + r.number + ") { ...Detail }";
    });
    doc += " }\n";
  }
  doc += "}\n";
  doc += `fragment Detail on PullRequest {
  body additions deletions changedFiles author { login }
  reviewRequests(first: 10) { totalCount nodes { requestedReviewer {
    ... on User { login } ... on Team { name } ... on Mannequin { login }
  } } }
  latestOpinionatedReviews(first: 20) { nodes { state } }
  latestReviews(first: 20) { nodes { author { login } state } }
  reviewThreads(first: ${MAX_REVIEW_THREADS}) {
    nodes { isResolved path comments(first: 1) { totalCount nodes { body createdAt url author { __typename login } } }
      latest: comments(last: 1) { nodes { author { login } } } }
  }
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
    __typename
    ... on CheckRun { name conclusion status detailsUrl }
    ... on StatusContext { context state targetUrl }
  } } } } } }
}
`;
  return doc;
}

// Arguments for exec("gh", ghArgs(document)).
export function ghArgs(document) {
  return ["api", "graphql", "-f", "query=" + document];
}

function cleanError(text) {
  const line = String(text).split("\n").find((l) => l.trim() !== "") || "";
  return line.trim().slice(0, MAX_ERROR_CHARS);
}

function firstError(value) {
  const e = value && value.errors;
  if (Array.isArray(e) && e.length && e[0] && typeof e[0].message === "string") return cleanError(e[0].message);
  return null;
}

// "pass" | "fail" | "pending" | "none" (cancelled/skipped carry no signal).
function stateOutcome(state) {
  switch (state) {
    case "SKIPPED": case "NEUTRAL": case "CANCELLED": case "STALE":
      return "none";
    case "FAILURE": case "TIMED_OUT": case "ACTION_REQUIRED": case "STARTUP_FAILURE": case "ERROR":
      return "fail";
    case "IN_PROGRESS": case "QUEUED": case "PENDING": case "WAITING": case "REQUESTED": case "EXPECTED":
      return "pending";
    default:
      return "pass";
  }
}

function checkOutcome(ctx) {
  const running = typeof ctx.status === "string" && ctx.status !== "COMPLETED";
  const outcome = ctx.conclusion || ctx.state;
  if (running || !outcome) return "pending";
  return stateOutcome(outcome);
}

function countsFrom(connection) {
  const counts = { pass: 0, fail: 0, pending: 0, skipped: 0 };
  const lists = ["checkRunCountsByState", "statusContextCountsByState"]
    .map((k) => connection && connection[k])
    .filter(Array.isArray);
  for (const list of lists) {
    for (const entry of list) {
      const outcome = stateOutcome(entry.state || "");
      const n = Number(entry.count) || 0;
      counts[outcome === "none" ? "skipped" : outcome] += n;
    }
  }
  return counts;
}

function rollup(counts) {
  if (counts.fail > 0) return "fail";
  if (counts.pending > 0) return "pending";
  if (counts.pass > 0) return "pass";
  return "none";
}

function decisionOf(node) {
  switch (node.reviewDecision) {
    case "APPROVED": return "approved";
    case "CHANGES_REQUESTED": return "changes";
    case "REVIEW_REQUIRED": return "required";
    default: return null;
  }
}

// One listing node -> { pr, fingerprint, sortKey } or null (not a PR).
function summaryFrom(node) {
  if (!node || typeof node.number !== "number") return null;
  const str = (k) => (typeof node[k] === "string" ? node[k] : "");
  const author = node.author && node.author.login ? node.author.login : null;
  const base = {
    number: node.number,
    title: str("title").trim(),
    url: str("url"),
    branch: str("headRefName"),
    author,
  };
  if (node.merged === true) {
    return {
      sortKey: str("mergedAt"),
      fingerprint: "",
      pr: {
        ...base,
        draft: false,
        review: null,
        ci: "none",
        ci_counts: { pass: 0, fail: 0, pending: 0, skipped: 0 },
        checks: [],
        threads: { human: 0, bot: 0 },
        conflict: false,
        queued: null,
        merged_at: str("mergedAt") || null,
      },
    };
  }
  const nodes = node.commits && node.commits.nodes;
  const rollupNode = nodes && nodes[0] && nodes[0].commit && nodes[0].commit.statusCheckRollup;
  const counts = countsFrom(rollupNode && rollupNode.contexts);
  const fingerprint = [
    str("updatedAt"),
    str("headRefOid"),
    (rollupNode && rollupNode.state) || "",
    str("reviewDecision"),
    counts.pass + "," + counts.fail + "," + counts.pending + "," + counts.skipped,
  ].join("|");
  return {
    sortKey: str("createdAt"),
    fingerprint,
    pr: {
      ...base,
      created_at: str("createdAt") || null,
      draft: node.isDraft === true,
      // UNKNOWN is computed lazily by GitHub; only CONFLICTING is news.
      conflict: node.mergeable === "CONFLICTING",
      queued: node.mergeQueueEntry ? node.mergeQueueEntry.state || "QUEUED" : null,
      review: decisionOf(node),
      ci: rollup(counts),
      ci_counts: counts,
      checks: [],
      threads: { human: 0, bot: 0 },
      merged_at: null,
    },
  };
}

// Reads the rate-limit window of a response: { remaining, reset_at (epoch ms) } | null.
export function rateFrom(value) {
  const rl = value && value.data && value.data.rateLimit;
  if (!rl || typeof rl.remaining !== "number" || typeof rl.resetAt !== "string") return null;
  const reset = Date.parse(rl.resetAt);
  return Number.isFinite(reset) ? { remaining: rl.remaining, reset_at: reset } : null;
}

// The GraphQL window of a REST `gh api rate_limit` answer (costs no points).
export function rateFromRest(value) {
  const g = value && value.resources && value.resources.graphql;
  if (!g || typeof g.remaining !== "number" || typeof g.reset !== "number") return null;
  return { remaining: g.remaining, reset_at: g.reset * 1000 };
}

// Parses a listing response for `searches` (as given to listDocument, with
// slug and kind). Returns
//   { repos: { slug: { open, merged, error } }, rate, viewer, fingerprints }
// Open PRs are sorted oldest first, merged by merge time. `fingerprints` maps
// "slug#number" to the fingerprint used to decide which details to refetch.
// A repo with a failed search gets `error` and empty lists.
export function parse(value, searches) {
  const fallback = firstError(value) || "no search result";
  const repos = {};
  const fingerprints = {};
  searches.forEach((s, i) => {
    const entry = repos[s.slug] || (repos[s.slug] = { open: [], merged: [], error: null });
    const nodes = value && value.data && value.data["r" + i] && value.data["r" + i].nodes;
    if (!Array.isArray(nodes)) {
      entry.error = entry.error || fallback;
      return;
    }
    const sums = nodes.map(summaryFrom).filter(Boolean);
    sums.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
    for (const sum of sums) {
      const pr = sum.pr;
      if (s.kind === "merged") entry.merged.push(pr);
      else {
        entry.open.push(pr);
        fingerprints[s.slug + "#" + pr.number] = sum.fingerprint;
      }
    }
  });
  for (const slug of Object.keys(repos)) {
    if (repos[slug].error) {
      repos[slug].open = [];
      repos[slug].merged = [];
    }
  }
  const viewer = (value && value.data && value.data.viewer && value.data.viewer.login) || "";
  return { repos, rate: rateFrom(value), viewer, fingerprints };
}

// Open PRs whose details must be fetched: [{ slug, number, fingerprint }].
// `cached` maps "slug#number" to a detail with a `fingerprint`.
export function detailRequests(repos, fingerprints, cached, full) {
  const out = [];
  for (const slug of Object.keys(repos)) {
    for (const pr of repos[slug].open) {
      const key = slug + "#" + pr.number;
      const fingerprint = fingerprints[key] || "";
      const have = cached && cached[key];
      if (full || !have || have.fingerprint !== fingerprint) out.push({ slug, number: pr.number, fingerprint });
    }
  }
  return out;
}

function derivedReview(node) {
  const states = ((node.latestOpinionatedReviews && node.latestOpinionatedReviews.nodes) || []).map((r) => r.state);
  if (states.includes("CHANGES_REQUESTED")) return "changes";
  if (states.includes("APPROVED")) return "approved";
  if (node.reviewRequests && node.reviewRequests.totalCount > 0) return "required";
  return null;
}

function checksOf(contexts) {
  const rank = { fail: 0, pending: 1 };
  const runs = [];
  for (const ctx of contexts) {
    const state = checkOutcome(ctx);
    if (state !== "fail" && state !== "pending") continue;
    const name = ctx.name || ctx.context;
    if (!name) continue;
    runs.push({ name, state, url: ctx.detailsUrl || ctx.targetUrl || null });
  }
  runs.sort((a, b) => rank[a.state] - rank[b.state] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return runs;
}

export const MAX_BODY_CHARS = 800;
export const MAX_COMMENT_CHARS = 400;
export const MAX_UNRESOLVED = 30;

const cut = (text, max) => {
  const t = typeof text === "string" ? text.trim() : "";
  return t.length > max ? t.slice(0, max) : t;
};

const REVIEW_STATES = { APPROVED: "approved", CHANGES_REQUESTED: "changes", COMMENTED: "commented", DISMISSED: "dismissed", PENDING: "pending" };

// Latest review of each reviewer: [{ login, state }], state one of
// "approved" | "changes" | "commented" | "dismissed" | "pending".
function reviewersOf(node) {
  const out = [];
  for (const r of (node.latestReviews && node.latestReviews.nodes) || []) {
    const login = r && r.author && r.author.login;
    if (login) out.push({ login, state: REVIEW_STATES[r.state] || "commented" });
  }
  return out;
}

// Names of the pending review requests (user login or team name).
function requestedOf(node) {
  const out = [];
  for (const r of (node.reviewRequests && node.reviewRequests.nodes) || []) {
    const who = r && r.requestedReviewer;
    const name = who && (who.login || who.name);
    if (name) out.push(name);
  }
  return out;
}

function detailFrom(node, viewer, fingerprint) {
  let human = 0;
  let bot = 0;
  // Unresolved threads (not resolved on GitHub, and not answered last by the PR's author) not
  // opened by the viewer, by their opening comment: who opened it, where,
  // and what it says. The card groups them per reviewer.
  const unresolved = [];
  const threads = (node.reviewThreads && node.reviewThreads.nodes) || [];
  const owner = node.author && node.author.login;
  for (const t of threads) {
    if (t.isResolved !== false) continue;
    // The PR's author answered last: the ball is in the reviewer's court, so it counts as resolved.
    const last = t.latest && t.latest.nodes && t.latest.nodes[0];
    if (owner && last && last.author && last.author.login === owner) continue;
    const c = t.comments && t.comments.nodes && t.comments.nodes[0];
    const author = c && c.author;
    if (viewer && author && author.login === viewer) continue;
    const isBot = Boolean(author && author.__typename === "Bot");
    if (isBot) bot++;
    else human++;
    if (c && unresolved.length < MAX_UNRESOLVED) {
      unresolved.push({
        author: (author && author.login) || "ghost",
        bot: isBot,
        at: String(c.createdAt || ""),
        body: cut(c.body, MAX_COMMENT_CHARS),
        path: typeof t.path === "string" ? t.path : null,
        url: c.url || null,
        replies: Math.max(0, ((t.comments && t.comments.totalCount) || 1) - 1),
      });
    }
  }
  const commits = node.commits && node.commits.nodes;
  const roll = commits && commits[0] && commits[0].commit && commits[0].commit.statusCheckRollup;
  const contexts = (roll && roll.contexts && roll.contexts.nodes) || [];
  const num = (k) => (typeof node[k] === "number" ? node[k] : 0);
  return {
    fingerprint,
    review: derivedReview(node),
    threads: { human, bot },
    checks: checksOf(contexts),
    body: cut(node.body, MAX_BODY_CHARS),
    additions: num("additions"),
    deletions: num("deletions"),
    files: num("changedFiles"),
    reviewers: reviewersOf(node),
    requested: requestedOf(node),
    unresolved,
  };
}

// Details of each request, in order: { detail } or { error }.
export function parseDetails(value, requests, viewer) {
  const fallback = firstError(value) || "no pull request result";
  const aliases = detailAliases(requests);
  return requests.map((r, i) => {
    const node = value && value.data && value.data["d" + aliases[i]] && value.data["d" + aliases[i]]["p" + r.number];
    if (!node || typeof node !== "object") return { error: fallback };
    return { detail: detailFrom(node, viewer, r.fingerprint) };
  });
}

// The detail an open PR from the doc was built from, or null when it carries none (no
// `detail_fp`, or written before the card fields). It seeds a cold poller's cache, so a restart
// or a mod reload refetches only what changed instead of every open PR.
export function detailOfPr(pr) {
  if (!pr || typeof pr.detail_fp !== "string" || typeof pr.body !== "string") return null;
  return {
    fingerprint: pr.detail_fp,
    review: pr.review ?? null,
    threads: { human: (pr.threads && pr.threads.human) || 0, bot: (pr.threads && pr.threads.bot) || 0 },
    checks: Array.isArray(pr.checks) ? pr.checks.map((c) => ({ ...c })) : [],
    body: pr.body,
    additions: pr.additions,
    deletions: pr.deletions,
    files: pr.files,
    reviewers: Array.isArray(pr.reviewers) ? pr.reviewers.map((r) => ({ ...r })) : [],
    requested: Array.isArray(pr.requested) ? pr.requested.slice() : [],
    unresolved: Array.isArray(pr.unresolved) ? pr.unresolved.map((u) => ({ ...u })) : [],
  };
}

// Joins a detail into an open PR (in place). GitHub's reviewDecision wins
// over the review derived from the details.
export function applyDetail(pr, detail) {
  if (!detail) return pr;
  pr.threads = { human: detail.threads.human, bot: detail.threads.bot };
  pr.checks = detail.checks.map((c) => ({ ...c }));
  if (pr.review === null) pr.review = detail.review;
  // Card fields; a detail cached before they existed leaves them untouched.
  if (typeof detail.body === "string") {
    pr.body = detail.body;
    pr.additions = detail.additions;
    pr.deletions = detail.deletions;
    pr.files = detail.files;
    pr.reviewers = (detail.reviewers || []).map((r) => ({ ...r }));
    pr.requested = (detail.requested || []).slice();
    pr.unresolved = (detail.unresolved || []).map((u) => ({ ...u }));
    delete pr.comment;
    pr.detail_fp = detail.fingerprint;
  }
  return pr;
}
