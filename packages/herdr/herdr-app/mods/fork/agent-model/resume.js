// How a chosen fr session opens (the logic bin/herdr-fr had): which terminal already runs it, or
// the folder and argv for a new one. No imports from the app.

/** Where a machine keeps its session launch modes, under its `<state>` folder. */
export const sessionsFile = (stateDir) => `${String(stateDir ?? "").replace(/\/+$/, "")}/herdr-app/claude-sessions.tsv`;

/** Session id → "sidekick" | "bare" from claude-sessions.tsv (the SessionStart hook's); first wins. */
export function parseModes(tsv) {
  const modes = new Map();
  for (const line of String(tsv ?? "").split("\n")) {
    const [id, mode] = line.split("\t");
    if (id && mode && !modes.has(id)) modes.set(id, mode.trim());
  }
  return modes;
}

/** The terminal running a Claude session: its claude.transcript label ends in `<id>.jsonl`. Only
 *  terminals of `machine` count (absent: this computer's, the ones with no `machine`). */
/** @param {string} id @param {any[]} [terminals] @param {{ machine?: string | null }} [opts] */
export function runningTerminal(id, terminals, { machine = null } = {}) {
  for (const t of terminals ?? []) {
    if ((t?.machine || null) !== (machine || null)) continue;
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
 * @param {any} session
 * @param {{ terminals?: any[], modes?: Map<string, string>, folderExists?: (dir: string) => boolean, home?: string, machine?: string | null }} [opts]
 */
export function plan(session, { terminals = [], modes = new Map(), folderExists = () => true, home = "", machine = null } = {}) {
  const cmd = session?.resume_command ?? [];
  if (!cmd.length) return null;
  const folder = session.directory && folderExists(session.directory) ? session.directory : home;
  const id = cmd[cmd.length - 1];
  const claude = cmd[cmd.length - 2] === "--resume" &&
    (cmd[0] === "claude" || cmd[0] === "cswap" || (cmd[0] === "env" && cmd[3] === "claude"));
  if (!claude) return { folder, argv: cmd };
  const terminal = runningTerminal(id, terminals, { machine });
  if (terminal) return { focus: terminal };
  if ((modes.get(id) ?? "sidekick") !== "sidekick") return { folder, argv: cmd };
  let argv;
  if (cmd[0] === "cswap") argv = ["kv", "--ai", "--", "cswap", cmd[2], ...cmd.slice(cmd.indexOf("--") + 1)];
  else if (cmd[0] === "env") argv = ["kv", "--ai", "--", "claude", ...cmd.slice(4)];
  else argv = ["kv", "--ai", "--", "claude", ...cmd.slice(1)];
  return { folder, argv };
}
