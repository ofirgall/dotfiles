// One poll cycle of the pull requests poller. Dependencies injected:
// makePoller({ exec, doc, now }). `doc` is makeDoc(...) from doc.js, `now()`
// returns epoch ms. The poller keeps what a cycle learned (details cache,
// remotes, backoff) between cycles; the shared state lives in the doc.

import { DOCS, canWrite } from "./docs.js";
import { nextDelay, LOW_BUDGET, REFILL_GRACE_MS } from "./pr-budget.js";
import { shouldPoll, nextLease, fit } from "./pull-requests.js";
import {
  buildSearches, mergedSince, mergedWindowHours, listDocument, detailDocument, ghArgs, parse, parseDetails, detailRequests,
  applyDetail, detailOfPr, isRateLimit, rateFrom, rateFromRest, MAX_OPEN, MAX_MERGED, MAX_DETAILS_PER_DOCUMENT, MAX_ERROR_CHARS,
} from "./github.js";

// GitHub repositories from git remotes; ported from the fork's github_repo_from_remote.
const PREFIXES = [
  "git@github.com:",
  "ssh://git@github.com/",
  "ssh://git@github.com:22/",
  "https://github.com/",
  "http://github.com/",
  "git://github.com/",
];

function validPart(part) {
  return part.length > 0 && /^[A-Za-z0-9._-]+$/.test(part);
}

// "owner/name" of a github.com remote in scp, ssh, https or git form, or null.
export function slugFromRemote(url) {
  if (typeof url !== "string") return null;
  const remote = url.trim();
  let rest = null;
  for (const prefix of PREFIXES) {
    if (remote.startsWith(prefix)) {
      rest = remote.slice(prefix.length);
      break;
    }
  }
  if (rest === null && remote.startsWith("https://")) {
    // https://user@github.com/owner/name
    const afterScheme = remote.slice("https://".length);
    const at = afterScheme.indexOf("@");
    if (at >= 0) {
      const hostPath = afterScheme.slice(at + 1);
      if (hostPath.startsWith("github.com/")) rest = hostPath.slice("github.com/".length);
    }
  }
  if (rest === null) return null;
  rest = rest.replace(/\/+$/, "");
  if (rest.endsWith(".git")) rest = rest.slice(0, -4);
  const slash = rest.indexOf("/");
  if (slash < 0) return null;
  const owner = rest.slice(0, slash);
  const name = rest.slice(slash + 1);
  return validPart(owner) && validPart(name) ? owner + "/" + name : null;
}

// Drops nulls and repeats. GitHub slugs are case-insensitive, so the first
// spelling wins. Order is kept.
export function dedupe(slugs) {
  const seen = new Set();
  const out = [];
  for (const slug of slugs || []) {
    if (typeof slug !== "string" || !slug) continue;
    const key = slug.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(slug);
  }
  return out;
}

const DOC_NAME = DOCS.pullRequests.name;
export const FULL_REFRESH_MS = 15 * 60000;
export const REMOTE_TTL_MS = 10 * 60000;

const MIN_POLL_S = 15;
const MAX_POLL_S = 3600;
const DEFAULT_POLL_S = 120;
const MIN_WAIT_MS = 5000;
const SLUG = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

function tryJson(text) {
  try {
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

function firstLine(text) {
  const line = String(text || "").split("\n").find((l) => l.trim() !== "") || "";
  return line.trim().slice(0, MAX_ERROR_CHARS);
}

export function pollIntervalMs(props) {
  const s = Number(props && props.poll_seconds);
  const seconds = Number.isFinite(s) && s > 0 ? s : DEFAULT_POLL_S;
  return Math.min(Math.max(seconds, MIN_POLL_S), MAX_POLL_S) * 1000;
}

export function makePoller({ exec, doc, now }) {
  const remotes = {}; // "machine|folder" -> { slug, at }
  const cache = {}; // "slug#number" -> detail
  let lastFull = 0;
  let backoffSteps = 0;
  let ghNoticed = false;

  // Runs gh. { code, stdout, stderr } or { missing: true } when it cannot start.
  async function gh(bin, args) {
    let res;
    try {
      res = await exec(bin, args, { timeout: 60000 });
    } catch (e) {
      return { missing: true, stderr: String((e && e.message) || e) };
    }
    if (res && res.code === 127) return { missing: true, stderr: String(res.stderr || "") };
    return res || { code: 1, stdout: "", stderr: "" };
  }

  async function remoteSlug(space, t) {
    const key = (space.machine || "") + "|" + space.folder;
    const known = remotes[key];
    if (known && t - known.at < REMOTE_TTL_MS) return known.slug;
    let slug = null;
    try {
      const opts = space.machine ? { on: space.machine } : {};
      const r = await exec("git", ["-C", space.folder, "remote", "get-url", "origin"], { ...opts, timeout: 10000 });
      if (r && r.code === 0) slug = slugFromRemote(r.stdout);
    } catch (_) {
      slug = null;
    }
    remotes[key] = { slug, at: t };
    return slug;
  }

  async function repoSlugs(spaces, props, t) {
    if (Array.isArray(props.repos)) return dedupe(props.repos.filter((s) => typeof s === "string" && SLUG.test(s)));
    const seen = new Set();
    const list = [];
    for (const s of spaces || []) {
      if (!s || !s.folder) continue;
      const key = (s.machine || "") + "|" + s.folder;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(s);
    }
    const out = [];
    for (let i = 0; i < list.length; i += 8) {
      out.push(...(await Promise.all(list.slice(i, i + 8).map((s) => remoteSlug(s, t)))));
    }
    return dedupe(out);
  }

  // One poll against GitHub. Returns { repos, rate, limited, failed, error, missing }.
  async function fetchAll(bin, slugs, props, previous, t) {
    const searches = buildSearches(slugs, props.user || "@me", mergedSince(mergedWindowHours(props), t));
    const res = await gh(bin, ghArgs(listDocument(searches)));
    if (res.missing) return { missing: true, error: "gh not found: install the GitHub CLI and run `gh auth login`" };
    const value = tryJson(res.stdout);
    if (!value || !value.data) {
      const text = firstLine(res.stderr) || firstLine(res.stdout) || "gh failed";
      return { failed: true, limited: isRateLimit(text + " " + (res.stderr || "") + (res.stdout || "")), error: text };
    }
    const listing = parse(value, searches);
    let rate = listing.rate;
    let limited = false;
    // Full refresh of the details every FULL_REFRESH_MS.
    const full = t - lastFull >= FULL_REFRESH_MS;
    const lowBudget = rate && rate.remaining < LOW_BUDGET;
    const requests = lowBudget ? [] : detailRequests(listing.repos, listing.fingerprints, cache, full);
    let detailsFailed = false;
    for (let i = 0; i < requests.length && !limited; i += MAX_DETAILS_PER_DOCUMENT) {
      const chunk = requests.slice(i, i + MAX_DETAILS_PER_DOCUMENT);
      const r = await gh(bin, ghArgs(detailDocument(chunk)));
      if (r.missing) return { missing: true, error: "gh not found: install the GitHub CLI and run `gh auth login`" };
      const dv = tryJson(r.stdout);
      if (!dv || !dv.data) {
        detailsFailed = true;
        limited = isRateLimit(firstLine(r.stderr) + " " + (r.stderr || "") + (r.stdout || ""));
        continue;
      }
      rate = rateFrom(dv) || rate;
      parseDetails(dv, chunk, listing.viewer).forEach((d, j) => {
        if (d.detail) cache[chunk[j].slug + "#" + chunk[j].number] = d.detail;
        else detailsFailed = true;
      });
    }
    if (full && !detailsFailed && !lowBudget) lastFull = t;
    const live = new Set();
    for (const slug of Object.keys(listing.repos)) {
      const entry = listing.repos[slug];
      if (entry.error) {
        const had = previous[slug];
        listing.repos[slug] = { open: had ? had.open : [], merged: had ? had.merged : [], error: entry.error };
        continue;
      }
      for (const pr of entry.open) {
        const key = slug + "#" + pr.number;
        live.add(key);
        applyDetail(pr, cache[key]);
      }
    }
    for (const key of Object.keys(cache)) if (!live.has(key) && !previousHas(previous, key)) delete cache[key];
    if (!rate) {
      const r = await gh(bin, ["api", "rate_limit"]);
      rate = rateFromRest(tryJson(r.stdout || ""));
    }
    const errors = Object.values(listing.repos).map((r) => r.error).filter(Boolean);
    const allFailed = slugs.length > 0 && errors.length === slugs.length;
    return {
      repos: listing.repos,
      rate,
      limited: limited || (allFailed && errors.some(isRateLimit)),
      failed: allFailed && !errors.some(isRateLimit),
      error: allFailed ? errors[0] : null,
    };
  }

  // A cold poller (a restart, a mod reload, a lease taken over) starts from the details the doc
  // already holds and from the doc's last full refresh, instead of refetching every open PR.
  let seeded = false;
  function seed(cur, previous) {
    if (seeded) return;
    seeded = true;
    if (!lastFull && Number.isFinite(cur.details_full_at)) lastFull = cur.details_full_at;
    for (const slug of Object.keys(previous)) {
      for (const pr of (previous[slug] && previous[slug].open) || []) {
        const key = slug + "#" + pr.number;
        const d = !cache[key] && detailOfPr(pr);
        if (d) cache[key] = d;
      }
    }
  }

  function previousHas(previous, key) {
    const [slug, number] = key.split("#");
    const r = previous[slug];
    return Boolean(r && r.error && r.open.some((p) => String(p.number) === number));
  }

  // One cycle. Input: { me, spaces: [{folder, machine}], props }.
  // Output: { polled, delayMs, events: [{kind}], error }. `polled` is false when
  // another window holds the lease (or the doc was unreachable).
  async function cycle({ me, spaces, props }) {
    props = props || {};
    const interval = pollIntervalMs(props);
    const ttl = Number(props.lease_ms) > 0 ? Number(props.lease_ms) : 3 * interval;
    const t = now();
    const events = [];
    let cur;
    try {
      cur = await doc.update(DOC_NAME, (v) => {
        if (!canWrite(v, 1)) return undefined;
        if (!shouldPoll(v, me, t)) return undefined;
        if (v && v.lease && v.lease.owner === me && v.lease.expires - t > ttl / 2) return undefined;
        return { ...(v || {}), v: 1, lease: nextLease(me, t, ttl) };
      });
    } catch (e) {
      return { polled: false, delayMs: Math.max(interval, MIN_WAIT_MS), events, error: String((e && e.message) || e) };
    }
    if (!cur || !cur.lease || cur.lease.owner !== me) {
      const left = cur && cur.lease && Number.isFinite(cur.lease.expires) ? cur.lease.expires - t : interval;
      return { polled: false, delayMs: Math.min(interval, Math.max(left + 1000, MIN_WAIT_MS)), events };
    }
    // A budget someone saw running dry still holds across a restart.
    if (cur.rate && cur.rate.remaining < LOW_BUDGET && cur.rate.reset_at > t) {
      return { polled: false, delayMs: Math.max(interval, cur.rate.reset_at - t + REFILL_GRACE_MS), events };
    }
    const slugs = await repoSlugs(spaces, props, t);
    const previous = (cur.repos && typeof cur.repos === "object") ? cur.repos : {};
    seed(cur, previous);
    const r = slugs.length
      ? await fetchAll(props.gh || "gh", slugs, props, previous, t)
      : { repos: {}, rate: cur.rate || null, error: null };
    let repos = r.repos;
    let error = r.error || null;
    if (!repos) {
      // Nothing new: keep what was shown.
      repos = {};
      for (const s of slugs) if (previous[s]) repos[s] = previous[s];
    }
    if (r.missing && !ghNoticed) {
      ghNoticed = true;
      events.push({ kind: "gh-missing", message: error });
    }
    const next = nextDelay({
      intervalMs: interval, rate: r.rate || cur.rate || null, limited: Boolean(r.limited),
      failed: Boolean(r.failed || r.missing), backoffSteps, now: t,
    });
    backoffSteps = next.backoffSteps;
    if (next.notice) error = next.notice;
    const rate = r.rate || (r.missing || r.failed ? cur.rate || null : null);
    const ordered = {};
    for (const s of slugs) {
      if (repos[s]) {
        ordered[s] = {
          open: repos[s].open.slice(0, MAX_OPEN),
          merged: repos[s].merged.slice(-MAX_MERGED),
          error: repos[s].error || null,
        };
      }
    }
    let written = null;
    try {
      written = await doc.update(DOC_NAME, (v) => {
        const lease = v && v.lease;
        const stolen = lease && lease.owner !== me && !shouldPoll(v, me, now());
        if (stolen || !canWrite(v, 1)) return undefined;
        // Merge over the stored value: fields this version does not know stay.
        const old = (v && v.repos && typeof v.repos === "object") ? v.repos : {};
        const out = {};
        for (const s of Object.keys(ordered)) {
          const was = old[s] && typeof old[s] === "object" ? old[s] : {};
          out[s] = { ...was, ...ordered[s] };
        }
        return fit({
          ...(v || {}), v: 1, lease: nextLease(me, now(), ttl), polled_at: now(), rate, error, repos: out,
          details_full_at: lastFull || null,
        });
      });
    } catch (e) {
      error = String((e && e.message) || e);
    }
    return { polled: true, delayMs: next.delayMs, events, error, value: written };
  }

  return { cycle };
}
