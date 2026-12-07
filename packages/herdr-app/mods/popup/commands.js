// What each key command runs in a popup terminal, as the TUI's `type = "popup"` keys did.
// No imports from the app.

const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// `t`: the focused terminal's address (the popup's own HC_TERMINAL_ID is the popup).
export const COMMANDS = {
  pick: { size: 0.8, cmd: () => "ez -a --on-enter herdr" },
  "pick-repo": { size: 0.8, cmd: () => "ez --on-enter herdr" },
  new: { size: 0.65, cmd: () => "ez --on-create herdr session new" },
  note: { size: 0.65, cmd: () => "ez session note open" },
  // fast-resume: Enter shows the session's terminal when it runs, else opens it in a new space
  // the way it ran (bin/herdr-fr).
  resume: { size: 0.85, cmd: () => "herdr-fr" },
  // The agent's reported state (herdr-app agents report it; nothing is detected from the screen).
  explain: {
    size: 0.8, height: 0.6, needs: "terminal",
    cmd: (t) => `out=$(hc get ${quote(t)} --json | jq -C '{address, state, status, status_ms, title, cwd, foreground, labels, exit_code, reason}' 2>&1); printf '%s\\n' "$out"; printf '%s' "$out" | sed 's/\\x1b\\[[0-9;]*m//g' | pbcopy; read -r`,
  },
  // Its screen and history in a file (path copied), for detection and bug reports.
  read: {
    size: 0.8, height: 0.6, needs: "terminal",
    cmd: (t) => `f=$(mktemp /tmp/herdr-read-XXXXXX) && hc read ${quote(t)} --lines 100000 > "$f" && printf '%s' "$f" | pbcopy && echo "Saved to $f (copied to clipboard)"; read -r`,
  },
  // The scrollback in $EDITOR (TUI edit_scrollback).
  scrollback: {
    size: 0.9, needs: "terminal",
    cmd: (t) => `f=$(mktemp /tmp/herdr-scrollback-XXXXXX) && hc read ${quote(t)} --lines 100000 > "$f" && \${EDITOR:-nvim} + "$f"; rm -f "$f"`,
  },
};

// Not popups: run in the background with a toast for the outcome (ctrl-b R; the TUI's prefix+r).
export const BACKGROUND = {
  // Touching the layout links makes the app reread them: it watches its own folder, not the link targets.
  reload: { title: "Reload config", cmd: "dots apply herdr-app --files-only --yes && touch -h ~/.config/herdr-app/layouts/*.json" },
};

/**
 * The `hc run` arguments for a command, or null for an unknown one (or one that needs a
 * focused terminal and has none). A bare zsh (-f: no startup files, ~0.25s faster than
 * an interactive one); the core's environment already has the PATH and EDITOR. `ez` is a
 * shell function, defined here from `ez init-shell`. HERDR_APP_HOME points `herdr-app` in
 * there at this window.
 */
export function runArgs(name, { cwd, appHome, terminal }) {
  const c = COMMANDS[name];
  if (!c || (c.needs === "terminal" && !terminal)) return null;
  const cmd = c.cmd(terminal);
  const ez = /^ez\b/.test(cmd) ? `eval "$(command ez init-shell zsh)"; ` : "";
  const script = `export HERDR_APP_HOME=${quote(appHome)}; ${ez}${cmd}`;
  return [
    "run", "--json", "--bg", "--no-parent", "--rm", "--label", "popup=1",
    ...(cwd ? ["--cwd", cwd] : []),
    "--", "zsh", "-fc", script,
  ];
}
