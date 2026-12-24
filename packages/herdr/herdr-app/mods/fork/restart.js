// Restarting an agent in place (pure): F8 in a Claude or Codex pane (nvim-aware hands it
// fork.restart:<terminal>) ends the agent, its shell comes back, and this types the
// command that resumes the same chat into it: new settings, hooks, plugins and binary,
// same conversation, same pane.
import { configDir } from "./agent-model/fork.js";

export const AGENTS = ["claude", "codex"];

const base = (p) => String(p ?? "").split("/").pop();

/** Shell-quotes one word for zsh/bash. */
export const shq = (s) => (/^[A-Za-z0-9_\/.,:@%+=-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);

/**
 * Which agent `t` (an `hc get --json` record) runs in front of its shell, else null: the
 * conversation it names (`session`) must be Claude's or Codex's, and its foreground process
 * that agent (not the shell it started from, nor whatever ran there after it exited).
 */
export function runningAgent(t, programKey = null) {
  const agent = t?.session?.agent;
  if (!AGENTS.includes(agent) || !t.session.id) return null;
  const fg = t.foreground;
  if (!fg?.pid || fg.pid === t.pid) return null;
  const front = base(fg.argv?.[0]);
  return front === agent || programKey === agent ? agent : null;
}

/**
 * The line typed into the shell to resume the chat. Claude's account is the transcript's config
 * dir (a non-default one is passed on, as fork's accountEnv does); Codex's is the CODEX_HOME its
 * process ran with. A prefix assignment, not `env`, so the shell's claude()/codex() wrappers run.
 */
export function resumeLine(agent, { id, folder = null, transcript = null, codexHome = null, home = "" }) {
  const cd = folder ? `cd -- ${shq(folder)} && ` : "";
  if (agent === "claude") {
    const dir = configDir(transcript);
    const env = dir && dir !== `${home}/.claude` ? `CLAUDE_CONFIG_DIR=${shq(dir)} ` : "";
    return `${cd}${env}claude --resume ${shq(id)}`;
  }
  if (agent === "codex") {
    const env = codexHome && codexHome !== `${home}/.codex` ? `CODEX_HOME=${shq(codexHome)} ` : "";
    return `${cd}${env}codex resume ${shq(id)}`;
  }
  return null;
}
