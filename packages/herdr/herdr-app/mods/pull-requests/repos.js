// GitHub repositories from git remotes. Pure; ported from the fork's
// github_repo_from_remote (src/app/pull_requests/github.rs).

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
