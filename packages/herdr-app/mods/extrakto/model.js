// Pure helpers for the extrakto mod (main.js). No imports from the app.

/** Key command -> the picker's starting filter, as the TUI plugin's actions. */
export const FILTERS = { open: "", "open-url": "url", "open-path": "path", "open-line": "line" };

/**
 * The terminals to read, the trigger last (its tokens end up first): every terminal pane of the
 * focused tab, like the TUI plugin's "all visible panes of the tab". Null without a terminal.
 */
export function targets(focusedInfo, paneList) {
  const trigger = focusedInfo?.shown ?? focusedInfo?.terminal;
  if (!trigger) return null;
  const others = paneList
    .filter((p) => p.tab === focusedInfo.tab && p.terminal && p.terminal !== trigger && p.terminal !== focusedInfo.terminal)
    .map((p) => p.terminal);
  return { trigger, read: [...others, trigger] };
}

/** `hc run` arguments for the picker popup, or null for an unknown command. */
export function runArgs(name, { script, read, result, cwd }) {
  if (!(name in FILTERS)) return null;
  return [
    "run", "--json", "--bg", "--no-parent", "--rm", "--label", "extrakto=1",
    ...(cwd ? ["--cwd", cwd] : []),
    "--", "python3", script, "--filter", FILTERS[name], "--result", result, ...read,
  ];
}

/** What `hc wait --json` said: true once the terminal is gone (exited or already removed). */
export function ended(waitResult) {
  if (waitResult.code !== 0) return true;
  try {
    const w = JSON.parse(waitResult.stdout);
    return Boolean(w.ended || w.error);
  } catch {
    return true;
  }
}

/** The picker's result file: {action: "insert", text} or nothing to do. */
export function insertion(text) {
  if (!text) return null;
  try {
    const r = JSON.parse(text);
    return r?.action === "insert" && typeof r.text === "string" && r.text ? r.text : null;
  } catch {
    return null;
  }
}
