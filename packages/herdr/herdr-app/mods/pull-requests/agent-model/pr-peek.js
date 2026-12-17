// Pure helpers of the pull request hover card (pr-card.js). Copied byte-identically into
// pull-requests/ (pull-requests/test/pr-card-sync.test.js keeps the copies equal).

/** A PR description as plain text: no HTML comments, images, code fences or markdown marks; at most `chars` characters. */
export function excerpt(markdown, chars = 240) {
  if (typeof markdown !== "string") return "";
  let s = markdown.replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?(-->|$)/g, "")
    .replace(/```[\s\S]*?(```|$)/g, "")
    .replace(/~~~[\s\S]*?(~~~|$)/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<img\b[^>]*>/gi, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<([a-z][a-z0-9+.-]*:[^>\s]+)>/gi, "$1")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*([-*+]|\d+\.)[ \t]+(\[[ xX]\][ \t]+)?/gm, "")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, "$1$2")
    .replace(/(^|[^\w_])_([^_\n]+)_(?!\w)/g, "$1$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/`([^`\n]*)`/g, "$1")
    .replace(/^[ \t]*([-*_])([ \t]*\1){2,}[ \t]*$/gm, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (s.length > chars) s = `${s.slice(0, Math.max(0, chars - 1)).trimEnd()}…`;
  return s;
}

const ORDER = { changes: 0, approved: 1, commented: 2, pending: 3 };

/** [{ login, state }] of a PR's reviewers: who reviewed plus who is requested (pending), without the author; changes, approved, commented, pending. */
export function reviewerList(pr) {
  const out = new Map();
  const author = typeof pr?.author === "string" ? pr.author.toLowerCase() : null;
  const add = (login, state) => {
    if (typeof login !== "string" || !login) return;
    const key = login.toLowerCase();
    if (key === author) return;
    const old = out.get(key);
    if (old && (ORDER[old.state] ?? 4) <= (ORDER[state] ?? 4)) return;
    out.set(key, { login, state });
  };
  for (const r of Array.isArray(pr?.reviewers) ? pr.reviewers : []) {
    if (r && r.state !== "dismissed") add(r.login, r.state in ORDER ? r.state : "commented");
  }
  for (const name of Array.isArray(pr?.requested) ? pr.requested : []) add(name, "pending");
  return [...out.values()].sort((a, b) => ORDER[a.state] - ORDER[b.state]);
}

/** Coarse age of an ISO time (or ms): 5m, 2h, 3d; "now" under a minute; null when unknown. `now` is ms. */
export function ago(iso, now = Date.now()) {
  const at = typeof iso === "number" ? iso : typeof iso === "string" ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at) || !Number.isFinite(now)) return null;
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** "+120 −30 · 4 files", or null when the PR has no size facts. */
export function diffLine(pr) {
  const num = (n) => typeof n === "number" && Number.isFinite(n);
  const { additions: a, deletions: d, files: f } = pr ?? {};
  if (!num(a) && !num(d) && !num(f)) return null;
  const parts = [];
  if (num(a) || num(d)) parts.push(`+${num(a) ? a : 0} −${num(d) ? d : 0}`);
  if (num(f)) parts.push(`${f} file${f === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

/**
 * A PR title as words for a wrapping row: [{ text, ticket }], ticket the key ("DR-8639") when the
 * word holds one, else null. Punctuation around a key stays in its word ("chore(DR-8639):").
 * With `ticketBase` (a personal setting, e.g. "https://example.atlassian.net/browse/") a word with a
 * key also carries `url`: the base plus the key.
 */
export function titleWords(title, ticketBase) {
  if (typeof title !== "string") return [];
  return title.split(/\s+/).filter(Boolean).map((text) => {
    const m = /\b([A-Z][A-Z0-9]+-\d+)\b/.exec(text);
    const word = { text, ticket: m ? m[1] : null };
    if (m && typeof ticketBase === "string" && ticketBase) word.url = ticketBase + m[1];
    return word;
  });
}

/** The PR's state: "merged", "closed", "queued", "draft" or "open". */
export function prState(pr) {
  if (pr?.merged_at) return "merged";
  if (pr?.closed_at || pr?.state === "closed") return "closed";
  if (pr?.queued) return "queued";
  if (pr?.draft) return "draft";
  return "open";
}

/** The PR's unresolved threads per reviewer: [{ who, bot, items }], people by most threads first
 *  (then name), every bot together last as { who: "bot", bot: true }. Null when the PR has no
 *  per-thread facts yet (a detail fetched before they existed). */
export function threadGroups(pr) {
  if (!Array.isArray(pr?.unresolved)) return null;
  const people = new Map();
  const bots = [];
  for (const u of pr.unresolved) {
    if (!u || typeof u !== "object") continue;
    if (u.bot) { bots.push(u); continue; }
    const who = typeof u.author === "string" && u.author ? u.author : "ghost";
    if (!people.has(who)) people.set(who, []);
    people.get(who).push(u);
  }
  const out = [...people].map(([who, items]) => ({ who, bot: false, items }))
    .sort((a, b) => b.items.length - a.items.length || (a.who < b.who ? -1 : a.who > b.who ? 1 : 0));
  if (bots.length) out.push({ who: "bot", bot: true, items: bots });
  return out;
}
