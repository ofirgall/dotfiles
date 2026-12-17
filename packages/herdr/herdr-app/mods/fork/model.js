// Forking Claude chats (pure): what to launch for a fork of a session, or to resume one, from its
// transcript path. The path says which session (its basename) and which account (the Claude
// config dir is everything before `/projects/`): a terminal the app starts does not inherit the
// parent's CLAUDE_CONFIG_DIR, and Claude then finds no such session.

/** The session id of a transcript path (`…/<id>.jsonl`), else null. */
export function sessionId(transcript) {
  if (typeof transcript !== "string") return null;
  const m = /([^/\\]+)\.jsonl$/.exec(transcript);
  return m ? m[1] : null;
}

/** The Claude config dir a transcript lives under (`<dir>/projects/<project>/<id>.jsonl`), else null. */
export function configDir(transcript) {
  if (typeof transcript !== "string") return null;
  const i = transcript.lastIndexOf("/projects/");
  return i > 0 ? transcript.slice(0, i) : null;
}

/**
 * `env` arguments that point Claude at the transcript's account: the default dir (`~/.claude`)
 * unsets CLAUDE_CONFIG_DIR (Claude keys its keychain entry on it), any other dir sets it.
 */
export function accountEnv(transcript, home) {
  const dir = configDir(transcript);
  if (!dir || dir === `${home}/.claude`) return ["-u", "CLAUDE_CONFIG_DIR"];
  return [`CLAUDE_CONFIG_DIR=${dir}`];
}

/** Claude's project folder name for a working folder: every character but a letter or digit is `-`. */
export const projectName = (dir) => String(dir).replace(/[^A-Za-z0-9]/g, "-");

/**
 * The folder a session must be resumed from. Claude finds a session only in the project of the folder it
 * starts in, which is the folder the chat started in (or the worktree Claude moved it into). A chat's
 * `claude.cwd` follows its `cd`s, so this walks up from each candidate (the chat's folders, best first)
 * to the one whose project is the transcript's; with none, the first candidate.
 */
export function sessionFolder(transcript, candidates) {
  const list = (candidates ?? []).filter((c) => typeof c === "string" && c.startsWith("/"));
  const parts = String(transcript ?? "").split("/");
  const project = parts.length > 2 ? parts[parts.length - 2] : null;
  if (project) {
    for (const c of list) {
      for (let d = c.replace(/\/+$/, ""); d; d = d.slice(0, d.lastIndexOf("/"))) {
        if (projectName(d) === project) return d;
      }
    }
  }
  return list[0] ?? null;
}

/** `session⇥mode` lines (claude-sessions.tsv, written by herdr-transcript.sh) → Map. */
export function parseModes(tsv) {
  const out = new Map();
  for (const line of String(tsv ?? "").split("\n")) {
    const [id, mode] = line.split("\t");
    if (id && mode) out.set(id, mode.trim());
  }
  return out;
}

// The parent's environment the fork does not take: what names the parent's hc terminal (the fork
// would relabel the parent and send notes to it), the parent's KoalaVim server, Claude's
// per-session internals, shell and terminal state, and the account (accountEnv's, from the
// transcript, is never wrong about it).
const NOT_INHERITED = /^(HC_.*|OSC7577_TOKEN|NVIM.*|SIDEKICK_NVIM|MYVIMRC|VIMRUNTIME|CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_PID|CLAUDE_CONFIG_DIR|HERDR_FORK.*|PWD|OLDPWD|SHLVL|_|TERM|TERM_.*|COLORTERM|__CF_.*|XPC_.*)$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * A process's environment as `[name, value]` pairs, from either
 *  - Linux `/proc/<pid>/environ` with its NULs turned into newlines (`linux: true`), or
 *  - macOS `ps -wwE -o command= -p <pid>`: the process's argv joined by spaces, then its
 *    variables, space-separated. `argv` (hc's foreground argv) strips the command; a value
 *    holding " NAME=" would split there, which no variable we pass on does.
 */
export function parseProcEnv(text, { argv = [], linux = false } = {}) {
  let s = String(text ?? "").replace(/\n+$/, "");
  if (!s) return [];
  if (linux) {
    return s.split("\n").map((l) => { const i = l.indexOf("="); return i > 0 ? [l.slice(0, i), l.slice(i + 1)] : null; }).filter((e) => e && NAME.test(e[0]));
  }
  const cmd = argv.join(" ");
  if (!cmd || !s.startsWith(cmd)) return [];
  s = s.slice(cmd.length).trimStart();
  return s.split(/ (?=[A-Za-z_][A-Za-z0-9_]*=)/).map((p) => { const i = p.indexOf("="); return i > 0 ? [p.slice(0, i), p.slice(i + 1)] : null; }).filter((e) => e && NAME.test(e[0]));
}

/** `NAME=value` arguments for `env` of the parent's variables a fork takes (NOT_INHERITED left out). */
export function inheritedEnv(pairs) {
  return (pairs ?? []).filter(([k]) => !NOT_INHERITED.test(k)).map(([k, v]) => `${k}=${v}`);
}

/** Whether session `id` runs as a KoalaVim sidekick (claude-sessions.tsv; resume's default too). */
export const isSidekick = (id, modes) => (modes?.get(id) ?? "sidekick") === "sidekick";

// KoalaVim's sidekick wrap, for sessions that started as one.
const wrap = (id, modes, argv) => (isSidekick(id, modes) ? ["kv", "--ai", "--", ...argv] : argv);

/**
 * The argv of a fork of the session at `transcript`, as session `child`, with `message` as its
 * first prompt (optional) and the parent's variables `inherit` (inheritedEnv). Null without a
 * session.
 */
export function forkArgv(transcript, { child, message = null, modes = new Map(), home = "", inherit = [] } = {}) {
  const parent = sessionId(transcript);
  if (!parent || !child) return null;
  // `env` goes around kv: Neovim passes its environment on to the claude it starts (sidekick's
  // herdr_app backend, inherited_env). kv hands claude its arguments split on spaces, so a
  // sidekick fork gets its message typed in once it runs (main.js), a bare one as an argument.
  const sidekick = isSidekick(parent, modes);
  return [
    "env", ...accountEnv(transcript, home), ...inherit,
    `HERDR_FORKED_FROM=${parent}`, `HERDR_FORKED_FROM_TRANSCRIPT=${transcript}`, `HERDR_FORK_SESSION=${child}`,
    ...wrap(parent, modes, ["claude", "--resume", parent, "--fork-session", "--session-id", child, ...(message && !sidekick ? [message] : [])]),
  ];
}

/** The argv that resumes the session at `transcript` the way it ran. Null without a session. */
export function resumeArgv(transcript, { modes = new Map(), home = "" } = {}) {
  const id = sessionId(transcript);
  if (!id) return null;
  return ["env", ...accountEnv(transcript, home), ...wrap(id, modes, ["claude", "--resume", id])];
}

/** The terminal that runs session `id` (its `claude.transcript` label), else null. */
export function runningTerminal(id, terminals) {
  if (!id) return null;
  for (const t of terminals ?? []) {
    if (sessionId(t?.labels?.["claude.transcript"]) === id) return t.address;
  }
  return null;
}

/** A fork's tab name: the parent's tab name with a fork mark (a numbered tab has none to keep). */
export function forkName(tabName) {
  const s = typeof tabName === "string" ? tabName.trim() : "";
  return s && !/^\d+$/.test(s) ? `${s} ⑂` : "⑂ fork";
}

/**
 * A fork request (herdr-fork's `{message, session, transcript}` JSON) → { message, session,
 * transcript } or null. `transcript` is the calling chat's own (from CLAUDE_CODE_SESSION_ID), which
 * beats the terminal's label: a `claude` run from the chat's shell relabels the terminal.
 */
export function parseRequest(text) {
  try {
    const r = JSON.parse(String(text ?? ""));
    if (!r || typeof r !== "object") return null;
    const message = typeof r.message === "string" && r.message.trim() ? r.message : null;
    const session = typeof r.session === "string" && /^[0-9a-f-]{36}$/i.test(r.session) ? r.session.toLowerCase() : null;
    const transcript = typeof r.transcript === "string" && r.transcript.startsWith("/") && r.transcript.endsWith(".jsonl") ? r.transcript : null;
    return { message, session, transcript };
  } catch {
    return null;
  }
}

/** A key or menu command: `tab[:<terminal>]`, `split[:<terminal>]` or `open:<transcript>`. */
export function parseCommand(name) {
  const i = String(name).indexOf(":");
  const verb = i < 0 ? name : name.slice(0, i);
  const arg = i < 0 ? null : name.slice(i + 1) || null;
  if (verb === "tab" || verb === "split") return { verb, terminal: arg };
  if (verb === "open" && arg) return { verb, transcript: arg };
  return null;
}

/**
 * The space to resume a chat in that no terminal runs: a local space with a pane in `folder` itself,
 * else one with a pane under it, else one whose pane `folder` is under (never the home folder).
 * First in space order wins. Null: open a new space.
 */
export function spaceFor(folder, spaces, panes, home) {
  if (!folder) return null;
  const strip = (p) => String(p ?? "").replace(/\/+$/, "");
  const f = strip(folder), h = strip(home);
  const local = (spaces ?? []).filter((s) => !s.machine);
  const rank = (cwd) => {
    const c = strip(cwd);
    if (!c) return 0;
    if (c === f) return 3;
    if (c.startsWith(`${f}/`)) return 2;
    if (c !== h && f.startsWith(`${c}/`)) return 1;
    return 0;
  };
  let best = null, bestRank = 0;
  for (const s of local) {
    // panes() name their tab, not their space: a space's panes are those in its tabs.
    const tabs = new Set((s.tabs ?? []).map((t) => t.id));
    const r = Math.max(0, ...(panes ?? []).filter((p) => p.space === s.id || tabs.has(p.tab)).map((p) => rank(p.cwd)));
    if (r > bestRank) { best = s.id; bestRank = r; }
  }
  return best;
}
