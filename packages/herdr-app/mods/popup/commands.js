// What each key command runs in a popup terminal, as the TUI's `type = "popup"` keys did.
// No imports from the app.

const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
// PowerShell single quotes: '' is a literal '.
const pwquote = (s) => `'${String(s).replace(/'/g, "''")}'`;

// `t`: the focused terminal's address (the popup's own HC_TERMINAL_ID is the popup).
// `cmd` runs in zsh (macOS, Linux); `pwsh` is the Windows version, in PowerShell (no zsh there).
// The ez commands are the same text in both shells.
export const COMMANDS = {
  pick: { size: 0.8, cmd: () => "ez -a --on-enter herdr" },
  "pick-repo": { size: 0.8, cmd: () => "ez --on-enter herdr" },
  new: { size: 0.65, cmd: () => "ez --on-create herdr session new" },
  note: { size: 0.65, cmd: () => "ez session note open" },
  // The agent's reported state (herdr-app agents report it; nothing is detected from the screen).
  explain: {
    size: 0.8, height: 0.6, needs: "terminal",
    cmd: (t) => `out=$(hc get ${quote(t)} --json | jq -C '{address, state, status, status_ms, title, cwd, foreground, labels, exit_code, reason}' 2>&1); printf '%s\\n' "$out"; printf '%s' "$out" | sed 's/\\x1b\\[[0-9;]*m//g' | pbcopy; read -r`,
    pwsh: (t) => `$out = (hc get ${pwquote(t)} --json | jq '{address, state, status, status_ms, title, cwd, foreground, labels, exit_code, reason}' 2>&1) -join [char]10; $out; Set-Clipboard -Value $out; $null = Read-Host`,
  },
  // Its screen and history in a file (path copied), for detection and bug reports.
  read: {
    size: 0.8, height: 0.6, needs: "terminal",
    cmd: (t) => `f=$(mktemp /tmp/herdr-read-XXXXXX) && hc read ${quote(t)} --lines 100000 > "$f" && printf '%s' "$f" | pbcopy && echo "Saved to $f (copied to clipboard)"; read -r`,
    pwsh: (t) => `$f = Join-Path ([IO.Path]::GetTempPath()) "herdr-read-$(Get-Random).txt"; hc read ${pwquote(t)} --lines 100000 > $f; Set-Clipboard -Value $f; "Saved to $f (copied to clipboard)"; $null = Read-Host`,
  },
  // The scrollback in $EDITOR (TUI edit_scrollback).
  scrollback: {
    size: 0.9, needs: "terminal",
    cmd: (t) => `f=$(mktemp /tmp/herdr-scrollback-XXXXXX) && hc read ${quote(t)} --lines 100000 > "$f" && \${EDITOR:-nvim} + "$f"; rm -f "$f"`,
    pwsh: (t) => `$f = Join-Path ([IO.Path]::GetTempPath()) "herdr-scrollback-$(Get-Random).txt"; hc read ${pwquote(t)} --lines 100000 > $f; $e = if ($env:EDITOR) { $env:EDITOR } else { 'nvim' }; & $e + $f; Remove-Item $f -ErrorAction SilentlyContinue`,
  },
};

// Not popups: run in the background with a toast for the outcome (ctrl-b R; the TUI's prefix+r).
export const BACKGROUND = {
  // Touching the layout links makes the app reread them: it watches its own folder, not the link targets.
  reload: {
    title: "Reload config",
    cmd: "dots apply herdr-app --files-only --yes && touch -h ~/.config/herdr-app/layouts/*.json",
    pwsh: "dots apply herdr-app --files-only --yes; if ($LASTEXITCODE) { exit $LASTEXITCODE }; Get-ChildItem ~/.config/herdr-app/layouts/*.json | ForEach-Object { $_.LastWriteTime = Get-Date }",
  },
};

/** The program and arguments that run a BACKGROUND command on this platform. */
export function backgroundArgs(name, { platform } = {}) {
  const b = BACKGROUND[name];
  if (!b) return null;
  return platform === "windows" ? ["pwsh", ["-NoProfile", "-NoLogo", "-Command", b.pwsh]] : ["zsh", ["-lc", b.cmd]];
}

/**
 * The `hc run` arguments for a command, or null for an unknown one (or one that needs a
 * focused terminal and has none). A bare zsh (-f: no startup files, ~0.25s faster than
 * an interactive one); the core's environment already has the PATH and EDITOR. `ez` is a
 * shell function, defined here from `ez init-shell`. HERDR_APP_HOME points `herdr-app` in
 * there at this window. On Windows the same in pwsh -NoProfile, with `ez init-shell pwsh`.
 */
export function runArgs(name, { cwd, appHome, terminal, platform }) {
  const c = COMMANDS[name];
  if (!c || (c.needs === "terminal" && !terminal)) return null;
  const head = ["run", "--json", "--bg", "--no-parent", "--rm", "--label", "popup=1", ...(cwd ? ["--cwd", cwd] : [])];
  if (platform === "windows") {
    const cmd = (c.pwsh ?? c.cmd)(terminal);
    const ez = /^ez\b/.test(cmd) ? "ez init-shell pwsh | Out-String | Invoke-Expression; " : "";
    const script = `$env:HERDR_APP_HOME = ${pwquote(appHome)}; ${ez}${cmd}`;
    return [...head, "--", "pwsh", "-NoProfile", "-NoLogo", "-Command", script];
  }
  const cmd = c.cmd(terminal);
  const ez = /^ez\b/.test(cmd) ? `eval "$(command ez init-shell zsh)"; ` : "";
  const script = `export HERDR_APP_HOME=${quote(appHome)}; ${ez}${cmd}`;
  return [...head, "--", "zsh", "-fc", script];
}
