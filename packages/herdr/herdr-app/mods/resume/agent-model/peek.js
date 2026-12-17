// The agent hover card's facts, read from the tail of a Claude transcript (pure: the read runs in
// main.js). Title (/rename, else the AI title), the last prompt you sent, the agent's last reply,
// the newest recap (away_summary), and the model, context size, folder and branch of the last turn.

/** Bytes read from the end of a transcript: enough for the last few turns. */
export const PEEK_BYTES = 524288;

/**
 * `[cmd, args]` printing the last `bytes` of a transcript. Claude Code moves a session's transcript
 * into another project folder when it enters a worktree (a `relocated` entry), while the terminal's
 * label keeps the old path: then the newest same-named file in a sibling project folder is read.
 */
export function tailCommand(path, bytes = PEEK_BYTES) {
  const i = path.lastIndexOf("/");
  const dir = i > 0 ? path.slice(0, i) : ".";
  const j = dir.lastIndexOf("/");
  const projects = j > 0 ? dir.slice(0, j) : ".";
  const file = path.slice(i + 1);
  return ["sh", ["-c", 'p="$1"; [ -f "$p" ] || p=$(ls -t "$2"/*/"$3" 2>/dev/null | head -1); [ -n "$p" ] && tail -c "$4" "$p"', "sh", path, projects, file, String(bytes)]];
}

/**
 * The newest same-named file among `siblings` (`[{ path, mtimeMs }]` in sibling project folders),
 * or null: `tailCommand`'s fallback as a pure function, for callers that read files themselves.
 * Only files in another project folder of the same projects root count.
 */
export function relocatedTranscript(path, siblings) {
  if (typeof path !== "string" || !path) return null;
  const i = path.lastIndexOf("/");
  const dir = i > 0 ? path.slice(0, i) : ".";
  const j = dir.lastIndexOf("/");
  const projects = j > 0 ? dir.slice(0, j) : ".";
  const file = path.slice(i + 1);
  let best = null;
  for (const s of Array.isArray(siblings) ? siblings : []) {
    const p = s?.path;
    if (typeof p !== "string" || p === path || !p.startsWith(projects + "/") || !p.endsWith("/" + file)) continue;
    // exactly <projects>/<folder>/<file>
    if (p.slice(projects.length + 1, -(file.length + 1)).includes("/")) continue;
    const t = Number.isFinite(s.mtimeMs) ? s.mtimeMs : 0;
    if (!best || t > best.t) best = { path: p, t };
  }
  return best ? best.path : null;
}

const text = (content) => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
};

// A prompt you typed, not a tool result, a command's echo or a reminder Claude Code injected.
function typedPrompt(e) {
  if (e.type !== "user" || e.isMeta || e.isSidechain || e.toolUseResult !== undefined) return null;
  const c = e.message?.content;
  if (Array.isArray(c) && c.some((b) => b?.type === "tool_result")) return null;
  const s = text(c).trim();
  if (!s || s.startsWith("<") || s.startsWith("[Request interrupted")) return null;
  return s;
}

const time = (e) => {
  const t = Date.parse(e?.timestamp ?? "");
  return Number.isFinite(t) ? t : null;
};

/**
 * The facts in `stdout`, the tail of a transcript (its first line may be cut: it is skipped
 * unless the tail is the whole file). Every field is null when absent.
 */
export function parsePeek(stdout, whole = false) {
  const lines = String(stdout ?? "").split("\n");
  if (!whole) lines.shift();
  const out = { title: null, aiTitle: null, prompt: null, reply: null, replyAt: null, recap: null, recapAt: null, model: null, context: null, cwd: null, branch: null, lastPrompt: null };
  for (const line of lines) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (!e || typeof e !== "object") continue;
    if (e.type === "custom-title" && e.customTitle) out.title = String(e.customTitle);
    else if (e.type === "ai-title" && e.aiTitle) out.aiTitle = String(e.aiTitle);
    else if (e.type === "last-prompt" && e.lastPrompt) out.lastPrompt = String(e.lastPrompt);
    else if (e.type === "system" && e.subtype === "away_summary" && typeof e.content === "string") { out.recap = e.content.trim(); out.recapAt = time(e); }
    else if (e.type === "user") { const p = typedPrompt(e); if (p) out.prompt = p; }
    else if (e.type === "assistant" && !e.isSidechain) {
      const m = e.message ?? {};
      if (typeof m.model === "string" && m.model !== "<synthetic>") out.model = m.model;
      const u = m.usage;
      if (u) {
        const n = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
        if (n > 0) out.context = n;
      }
      const s = text(m.content).trim();
      if (s) { out.reply = s; out.replyAt = time(e); }
    }
    if (typeof e.cwd === "string" && e.cwd) out.cwd = e.cwd;
    if (typeof e.gitBranch === "string" && e.gitBranch && e.gitBranch !== "HEAD") out.branch = e.gitBranch;
  }
  out.title = out.title ?? out.aiTitle;
  out.prompt = out.prompt ?? out.lastPrompt;
  // A recap older than the last reply is stale: the agent has moved on since.
  if (out.recap && out.replyAt && out.recapAt && out.recapAt < out.replyAt) out.recap = null;
  delete out.aiTitle;
  delete out.lastPrompt;
  return out;
}

/** "203k" for a token count. */
export function tokens(n) {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  if (n < 1000) return String(n);
  if (n < 1e6) return `${Math.round(n / 1000)}k`;
  return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)}M`;
}

/** "opus 5.5" for "claude-opus-5-5[1m]"; other names as given. */
export function modelName(id) {
  if (typeof id !== "string" || !id) return null;
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(id);
  return m ? `${m[1]} ${m[2]}.${m[3]}` : id;
}

/** `path` with the home folder as `~`. */
export function tilde(path, home) {
  if (typeof path !== "string" || !path) return null;
  return home && (path === home || path.startsWith(home + "/")) ? "~" + path.slice(home.length) : path;
}

/** Markdown reduced to what a few lines of plain text can show: no fences, marks or link targets. */
export function plain(s) {
  if (typeof s !== "string") return "";
  return s
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/^[ \t]*\|?[ \t:|-]+\|[ \t:|-]*$/gm, "")
    .replace(/^[ \t]*\|(.*?)\|?[ \t]*$/gm, (_, row) => row.split("|").map((c) => c.trim()).filter(Boolean).join(" · "))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
