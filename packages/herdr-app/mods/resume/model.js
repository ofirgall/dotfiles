// Pure logic of the resume dialog: fr's arguments and output, the preview's turns, and how a
// chosen session opens (the logic bin/herdr-fr had). No imports from the app.

/** Rows a search asks fr for; the list is a ranked top, not every session. */
export const LIMIT = 150;

/** fr's dark-theme color for the agents it knows; others take the theme's accent. */
export const AGENT_COLOR = {
  antigravity: "#4285f4", claude: "#e87b35", codex: "#00a67e", hermes: "#ffbf00", kimi: "#38bdf8",
};

/** The query fr sees: the typed text plus the chosen account (`account:` is fr's keyword). */
export function frQuery(text, account) {
  const q = String(text ?? "").trim();
  return account ? `${q} account:${account}`.trim() : q;
}

/**
 * fr arguments for a ranked page of sessions. The index is served as it is (--no-refresh),
 * so typing stays instant; `refreshArgs` updates it once per open.
 */
export function searchArgs(text, { account = null, agent = null, offset = 0, limit = LIMIT, snippet = false } = {}) {
  const args = ["--json", "--no-refresh", "--limit", String(limit)];
  if (offset) args.push("--offset", String(offset));
  if (agent) args.push("--agent", agent);
  if (snippet) args.push("--snippet");
  const q = frQuery(text, account);
  if (q) args.push(q);
  return args;
}

/** Scans for new and changed sessions, returning nothing worth reading. */
export const refreshArgs = () => ["--json", "--limit", "1"];

/** The sessions of fr's JSON output, [] for anything else. */
export function parseSessions(stdout) {
  try {
    const out = JSON.parse(stdout);
    return Array.isArray(out?.sessions) ? out.sessions : [];
  } catch {
    return [];
  }
}

/** fr's count of every match (its meta.total), or null. */
export function parseTotal(stdout) {
  try {
    const total = JSON.parse(stdout)?.meta?.total;
    return Number.isInteger(total) ? total : null;
  } catch {
    return null;
  }
}

/** Every session, light enough to read once per open for the filter chips. */
export const allArgs = () => ["--json", "--no-refresh", "--all"];

/** The accounts and agents among sessions, in first-seen order, for the filter chips. */
export function facets(sessions) {
  const accounts = [];
  const agents = [];
  for (const s of sessions) {
    if (s.account && !accounts.includes(s.account)) accounts.push(s.account);
    if (s.agent && !agents.includes(s.agent)) agents.push(s.agent);
  }
  return { accounts, agents };
}

/** An account's short name: "default", else the email's local part. */
export const accountLabel = (account) => (account ? String(account).split("@")[0] : "");

/** Steps through [null, ...list] (null: all) by `by`, wrapping. */
export function cycle(list, current, by = 1) {
  const all = [null, ...list];
  const at = Math.max(0, all.indexOf(current));
  return all[(at + by + all.length) % all.length];
}

/** "now", "5m", "3h", "2d", "6w", "4mo", "1y" from an ISO time. */
export function ago(timestamp, now = Date.now()) {
  const t = Date.parse(timestamp);
  if (Number.isNaN(t)) return "";
  const m = Math.max(0, Math.floor((now - t) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 14) return `${d}d`;
  if (d < 60) return `${Math.floor(d / 7)}w`;
  if (d < 365) return `${Math.floor(d / 30)}mo`;
  return `${Math.floor(d / 365)}y`;
}

export const tilde = (p, home) => (home && p?.startsWith(home) ? `~${p.slice(home.length)}` : p || "");

/**
 * fr's snippet as turns: a user turn starts with "» ", an agent turn with two spaces. fr marks
 * only a message's first paragraph, so an unmarked paragraph continues the turn before it;
 * "..." (where fr cut the text) and text before any turn are "other".
 */
export function turns(snippet) {
  const out = [];
  // fr marks a cut with a "..." line at the start or end, inside the first or last turn.
  const text = String(snippet ?? "").replace(/^\.\.\.\n/, "...\n\n").replace(/\n\.\.\.$/, "\n\n...");
  for (const block of text.split("\n\n")) {
    if (!block.trim()) continue;
    if (block.trimStart().startsWith("» ")) {
      out.push({ role: "user", text: block.trimStart().split("\n").map((l) => l.replace(/^» /, "")).join("\n") });
    } else if (block.startsWith("  ")) {
      out.push({ role: "agent", text: block.split("\n").map((l) => l.replace(/^ {2}/, "")).join("\n") });
    } else if (block !== "..." && out.length && out[out.length - 1].role !== "other") {
      out[out.length - 1].text += `\n\n${block}`;
    } else out.push({ role: "other", text: block });
  }
  return out;
}

/** Search words of a query (what the preview highlights), lowercased, without keywords. */
export function terms(text) {
  return String(text ?? "")
    .split(/\s+/)
    .filter((w) => w && !/^-?(agent|dir|date|account):/i.test(w))
    .map((w) => w.toLowerCase());
}

/** [start, end) of every case-insensitive match of `words` in text, in order, not overlapping. */
export function hits(text, words) {
  const lower = String(text ?? "").toLowerCase();
  const ws = (words ?? []).filter(Boolean);
  const out = [];
  let i = 0;
  for (;;) {
    let at = -1;
    let len = 0;
    for (const w of ws) {
      const j = lower.indexOf(w, i);
      if (j !== -1 && (at === -1 || j < at || (j === at && w.length > len))) {
        at = j;
        len = w.length;
      }
    }
    if (at === -1) return out;
    out.push([at, at + len]);
    i = at + len;
  }
}

/** Session id → "sidekick" | "bare" from claude-sessions.tsv (the SessionStart hook's); first wins. */
export function parseModes(tsv) {
  const modes = new Map();
  for (const line of String(tsv ?? "").split("\n")) {
    const [id, mode] = line.split("\t");
    if (id && mode && !modes.has(id)) modes.set(id, mode.trim());
  }
  return modes;
}

/** The terminal running a Claude session: its claude.transcript label ends in `<id>.jsonl`. */
export function runningTerminal(id, terminals) {
  for (const t of terminals ?? []) {
    const transcript = t?.labels?.["claude.transcript"];
    if (transcript && transcript.split("/").pop() === `${id}.jsonl`) return t.address;
  }
  return null;
}

/**
 * What Enter does with a session:
 *  - { focus: terminal } when a terminal already runs it;
 *  - else { folder, argv } for space.new, in the session's folder ($HOME when gone), launched
 *    the way it ran. fr's Claude commands are `claude …`, `env -u CLAUDE_CONFIG_DIR claude …`
 *    (the default store while the env points at a cswap profile) and `cswap run <account> -- …`,
 *    all ending in `--resume <id>`. One that ran as a KoalaVim sidekick (or wasn't recorded,
 *    as almost every Claude session here runs in kv) reopens under `kv --ai --`, kv as its
 *    parent; one recorded "bare" keeps fr's command. Other agents keep fr's command.
 */
export function plan(session, { terminals = [], modes = new Map(), folderExists = () => true, home = "" } = {}) {
  const cmd = session?.resume_command ?? [];
  if (!cmd.length) return null;
  const folder = session.directory && folderExists(session.directory) ? session.directory : home;
  const id = cmd[cmd.length - 1];
  const claude = cmd[cmd.length - 2] === "--resume" &&
    (cmd[0] === "claude" || cmd[0] === "cswap" || (cmd[0] === "env" && cmd[3] === "claude"));
  if (!claude) return { folder, argv: cmd };
  const terminal = runningTerminal(id, terminals);
  if (terminal) return { focus: terminal };
  if ((modes.get(id) ?? "sidekick") !== "sidekick") return { folder, argv: cmd };
  let argv;
  if (cmd[0] === "cswap") argv = ["kv", "--ai", "--", "cswap", cmd[2], ...cmd.slice(cmd.indexOf("--") + 1)];
  else if (cmd[0] === "env") argv = ["kv", "--ai", "--", "claude", ...cmd.slice(4)];
  else argv = ["kv", "--ai", "--", "claude", ...cmd.slice(1)];
  return { folder, argv };
}
