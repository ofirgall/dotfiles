// What each key command runs, as the TUI's `ctrl-b e/E/n/N` popups did. No imports from the app.

export const COMMANDS = {
  pick: { cmd: "ez -a --on-enter herdr", size: 0.8 },
  "pick-repo": { cmd: "ez --on-enter herdr", size: 0.8 },
  new: { cmd: "ez --on-create herdr session new", size: 0.65 },
  note: { cmd: "ez session note open", size: 0.65 },
};

const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/**
 * The `hc run` arguments for a command, or null for an unknown one. `ez` is a shell function
 * (it cds and runs plugin commands after the picker), so it runs in an interactive zsh;
 * HERDR_APP_HOME points `herdr-app` in there at this window, not the installed one.
 */
export function runArgs(name, { cwd, appHome }) {
  const c = COMMANDS[name];
  if (!c) return null;
  const script = `export HERDR_APP_HOME=${quote(appHome)}; ${c.cmd}`;
  return [
    "run", "--json", "--bg", "--no-parent", "--rm", "--label", "ez-popup=1",
    ...(cwd ? ["--cwd", cwd] : []),
    "--", "zsh", "-ic", script,
  ];
}
