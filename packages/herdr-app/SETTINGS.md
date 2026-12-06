# herdr-app package: why some settings are set

`settings.json` is JSON and can't hold comments, so the reasons live here.
(`AGENTS.md` in this folder is a link to the app's own guide, which the app
rewrites on every start: don't put notes there.) This file isn't linked
anywhere (it's not in `package.toml`).

## Wheel speed in programs that take the wheel

How far one mouse wheel notch scrolls a program = wheel reports Herdr sends ×
what the program does per report. On macOS a notch sends 3 × speed reports,
whole reports only, with the fraction carried to the next notch:
0.34 → 1 report a notch, 0.67 → 2, 1 → 3; 0.1 → 1 every 3-4 notches.

- `terminal_tui_scroll_speed: 0.1`: the speed for programs that take the
  wheel (mouse reporting or the alternate screen) without their own entry
  below. Already set before the entries below existed.
- `terminal_tui_scroll_speed_by_program.claude: 0.34`: Claude Code's
  fullscreen TUI gets 1 report a notch. Claude moves 1 row per report
  (`CLAUDE_CODE_SCROLL_SPEED: "1"` in the claude package; see its
  AGENTS.md), so a notch scrolls 1 row, and Herdr slides it into place
  instead of jumping. At 0.1 it moved only every 3-4 notches.
  The key is the program's `programs.json` key (`claude` matches `claude`
  and `claude-code`; `cswap run` execs claude, so it's matched too); an
  unlisted program goes by its process name.

Needs herdr-app with `terminal_tui_scroll_speed_by_program` (added December
2026). An older build ignores the key, and drops it if it rewrites settings.json.
