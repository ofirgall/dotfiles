// Pure naming rules of herdr-automatic-rename (naming.sh, the title lift in
// automatic-rename.sh, and its manual-rename state machine), ported for herdr-app.
// No imports from the app: everything here is string in, string out.
import { ICONS } from "./icons.js";

// The knobs of naming.sh / icons.sh at their defaults. The user's config.sh only
// touches numbering (INDEX_FORMAT*, AUTO_INDEX_WORKSPACES) and SHOW_BRANCH (unused by
// this plugin version), so naming runs on the defaults. Override in CONFIG below.
export const DEFAULTS = {
  NAME_TABS: true,
  MAX_NAME_LEN: 20,
  SHOW_PROGRAM_ARGS: false,
  AGENT_TITLES: true,
  // No cap on a task title: the tab bar and sidebar truncate it with an ellipsis, and
  // a cut copy would no longer match the title it came from. A number caps it.
  MAX_TITLE_LEN: Infinity,
  SHELL_NAME: "zsh", // ${SHELL##*/}
  HIDE_SHELL: false,
  SHELLS: ["zsh", "bash", "sh", "fish", "dash", "ksh"],
  NAME_ONLY_PROGRAMS: ["nvim", "vim", "vi", "view", "gvim", "git", "lazygit", "gitui", "lazydocker",
    "claude", "codex", "aider", "pi", "gemini", "cursor", "cursor-agent", "devin", "agy", "antigravity", "cline", "omp",
    "mastracode", "opencode", "copilot", "kimi", "kiro", "kiro-cli", "droid", "amp", "grok", "hermes", "kilo", "qodercli",
    "qwen", "maki"],
  IGNORED_PROGRAMS: ["ls", "eza", "ll", "la", "cd", "z", "zoxide", "cat", "bat", "less", "more", "echo", "pwd", "clear",
    "which", "man", "head", "tail", "wc", "cp", "mv", "rm", "mkdir", "touch", "fzf", "sudo", "doas"],
  // kv: KoalaVim's launcher; `kv --ai` runs an agent inside Neovim.
  WRAPPER_PROGRAMS: ["kv", "node", "bun", "deno", "npx", "bunx", "npm", "pnpm", "yarn", "python", "python3", "uv", "uvx", "pipx", "ruby"],
  // `sed -E` rewrites as [pattern, replacement] (\1 -> $1); like sed, the first match only.
  SUBSTITUTE_SETS: [[".*ipython([32])", "ipython$1"], [".*poetry shell.*", "poetry"]],
  TITLE_IGNORE: ["claude code", "codex cli", "gemini cli", "opencode", "amp code", "cursor agent", "new session", "untitled"],
  TITLE_BRANDS: { pi: "π", omp: "π" },
  PROGRAM_ALIASES: {},
  ICONS_ENABLED: false,
  ICON_STYLE: "name_and_icon",
  ICON_FALLBACK: "?",
  ICON_MAP: {},
};

export function config(overrides = {}) {
  const c = { ...DEFAULTS, ...overrides };
  if (c.MAX_TITLE_LEN == null) c.MAX_TITLE_LEN = Infinity;
  return c;
}

const chars = (s) => [...s];
const asciiLower = (s) => s.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
const CNTRL = /[\u0000-\u001f\u007f]/g;
// jq's [[:alnum:]] under Oniguruma is Unicode-aware.
const LEAD = /^[^\p{L}\p{N}]+/u;

/** ar_icon: ICON_MAP, then the builtin map, then the fallback. */
export function icon(prog, c) {
  if (!prog) return "";
  if (Object.hasOwn(c.ICON_MAP, prog)) return c.ICON_MAP[prog];
  if (Object.hasOwn(ICONS, prog)) return ICONS[prog];
  return c.ICON_FALLBACK;
}

function subst(s, c) {
  for (const [re, to] of c.SUBSTITUTE_SETS) s = s.replace(new RegExp(re), to);
  return s;
}

/**
 * AR_JQ_TASK's `task`: a terminal title as a task. Control characters become spaces,
 * the leading run of non-alphanumerics (a spinner glyph) goes, so does the agent's
 * brand at the very front, and whitespace is trimmed at the end and collapsed inside.
 */
export function task(title, agent, c) {
  let t = String(title ?? "").replace(CNTRL, " ").replace(LEAD, "");
  const brand = c.TITLE_BRANDS[asciiLower(String(agent ?? ""))] ?? "";
  if (brand) {
    const n = chars(brand).length;
    const cs = chars(t);
    if (asciiLower(cs.slice(0, n).join("")) === asciiLower(brand) && (cs.length === n || !/^[\p{L}\p{N}]/u.test(cs[n]))) {
      t = cs.slice(n).join("");
    }
    t = t.replace(LEAD, "");
  }
  return t.replace(/\s+$/u, "").replace(/\s+/gu, " ");
}

/**
 * ar_title_clean: the task a title describes, or "" when it names the agent, the
 * pane's directory, a bare number or a path ending in that directory.
 * t: the task; dirlc: the pane's directory name, lowercased (may be ""); kind: the agent.
 */
export function titleClean(t, dirlc, kind, c) {
  if (!t) return "";
  if (!/[^0-9]/.test(t)) return "";
  const lower = asciiLower(t);
  const ignore = c.TITLE_IGNORE.map(asciiLower);
  if ([kind, `${kind} code`, dirlc, ...ignore].includes(lower)) return "";
  if (!/\s/.test(lower)) {
    const tail = lower.replace(/\/$/, "").split("/").pop();
    if (dirlc && (tail === dirlc || tail === dirlc.replace(/^\./, ""))) return "";
  }
  return t;
}

/** ar_format: the final tab label for a program (""= a bare prompt), its command line, and a task title. */
export function format(prog, cmdline, title, c) {
  let name;
  let isShell = false;
  let max = c.MAX_NAME_LEN;
  const aliased = prog && !title ? c.PROGRAM_ALIASES[prog] ?? "" : "";
  if (title) {
    name = title;
    max = c.MAX_TITLE_LEN;
  } else if (!prog) {
    name = c.SHELL_NAME;
    isShell = true;
  } else if (aliased) {
    name = aliased;
  } else if (c.SHELLS.includes(prog) || prog === c.SHELL_NAME) {
    name = prog;
    isShell = true;
  } else if (c.IGNORED_PROGRAMS.includes(prog)) {
    name = c.SHELL_NAME;
    isShell = true;
  } else if (c.NAME_ONLY_PROGRAMS.includes(prog)) {
    name = subst(prog, c);
  } else if (c.SHOW_PROGRAM_ARGS && cmdline) {
    name = subst(cmdline, c);
  } else {
    name = subst(prog, c);
  }

  if (c.HIDE_SHELL && isShell) return "";

  if (c.ICONS_ENABLED && prog && !isShell && name !== c.SHELL_NAME) {
    let ic = icon(prog, c);
    if (c.ICON_STYLE === "icon" && ic && ic === c.ICON_FALLBACK) ic = "";
    if (ic) {
      if (c.ICON_STYLE === "icon") name = ic;
      else if (c.ICON_STYLE !== "name") name = `${ic} ${name}`;
    }
  }

  // tr -s '[:cntrl:] ' ' ', then one space off each end.
  name = name.replace(CNTRL, " ").replace(/ {2,}/g, " ");
  name = name.replace(/^ /, "").replace(/ $/, "");

  const cs = chars(name);
  if (cs.length > max) {
    name = cs.slice(0, max).join("");
    if (title) {
      const i = name.lastIndexOf(" ");
      const short = i < 0 ? name : name.slice(0, i);
      if (chars(short).length >= Math.floor(max / 2)) name = short;
    }
  }
  return name;
}

/** The program a foreground process was invoked as: argv[0] (login shell's "-" and any path off), else its name. */
export function programOf(fg) {
  const raw = fg?.argv?.[0] ?? fg?.name ?? "";
  return String(raw).replace(CNTRL, " ").replace(/^-/, "").split("/").pop();
}

/**
 * The pane a tab is named after: the focused pane when an agent runs there, else a
 * pane whose agent is working or blocked, else any agent pane (an idle agent still
 * names the tab over a helper pane beside it, such as KoalaVim's editor), else the
 * focused pane, else the sole pane; null when none answers.
 * panes: the tab's terminal panes ({ focused, status, program: { agent } }).
 */
export function pickPane(panes) {
  const terms = panes.filter((p) => p.terminal);
  const focused = terms.find((p) => p.focused);
  if (focused?.program?.agent) return focused;
  const busy = terms.find((p) => p.program?.agent && (p.status === "working" || p.status === "blocked"));
  if (busy) return busy;
  const agent = terms.find((p) => p.program?.agent);
  if (agent) return agent;
  if (focused) return focused;
  return terms.length === 1 ? terms[0] : null;
}

/**
 * The tab name an agent's terminal title gives: its task, or null when the pane runs
 * no agent or its title names no task. Same facts as tabName.
 */
export function titleName(f, c) {
  const agent = f.agent || "";
  if (!c.AGENT_TITLES || !agent) return null;
  const dirlc = asciiLower(String(f.dir ?? "").replace(CNTRL, " ").split("/").pop() ?? "");
  const title = f.terminal && f.title === f.terminal ? "" : f.title;
  const t = titleClean(task(title, agent, c), dirlc, agent, c);
  return t ? format(agent, "", t, c) : null;
}

/**
 * ar_tab_name: a tab's base name from its pane's facts, or null when it can't be
 * computed (no foreground program yet), which keeps the tab's current name.
 * f: { agent: agent kind or "", title, dir: the pane's folder, fg: { argv, name } | null,
 *      terminal: the pane's terminal address }
 * Herdr shows the terminal's address (t4h) as its title while the program sets none,
 * so a title equal to the address is no task.
 */
export function tabName(f, c) {
  const titled = titleName(f, c);
  if (titled) return titled;
  const agent = f.agent || "";
  let prog = programOf(f.fg);
  let cmd = (f.fg?.argv ?? []).join(" ").replace(CNTRL, " ");
  if (!prog) return null;
  if (c.WRAPPER_PROGRAMS.includes(prog) && agent) {
    prog = agent;
    cmd = agent;
  }
  return format(prog, cmd, "", c);
}

/**
 * ar_name_eligible: whether the mod may name a tab, and its new state.
 * state: { enabled: true | false | undefined, auto: the name last set };
 * tab: { name, named }; force: the reset action targets it.
 * Returns { ok, state }.
 */
export function eligible(state, tab, force = false) {
  const cleared = !tab.named;
  if (force) return { ok: true, state };
  if (state?.enabled === undefined) {
    // First sight: adopt a tab nobody named; one named by hand opts out.
    return cleared ? { ok: true, state } : { ok: false, state: { enabled: false, auto: "" } };
  }
  if (state.enabled === false) return { ok: cleared, state };
  if (tab.name === state.auto || cleared) return { ok: true, state };
  return { ok: false, state: { enabled: false, auto: "" } }; // renamed by hand
}
