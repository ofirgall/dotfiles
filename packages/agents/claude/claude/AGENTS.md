# claude package: why some settings are set

`settings.json` is JSON and can't hold comments, so the reasons live here.
Add a line when you add a setting whose purpose isn't obvious from its name.

## Scrolling the fullscreen TUI (`"tui": "fullscreen"`) inside Herdr

Both are in `settings.json`'s `env` block.

- `CLAUDE_CODE_FORCE_SYNC_OUTPUT: "1"`: makes Claude scroll its message list
  with a scroll region (`CSI t;b r` + `CSI n S/T`) instead of repainting the
  rows. Herdr reads those moves and slides the region into place over 120ms,
  so the scroll is smooth instead of jumping (herdr-app
  `src/tui_scroll.rs`). Claude only uses scroll regions when it believes the
  terminal supports synchronized output (mode 2026). It decides once at
  startup, before the terminal answers its query, by checking
  `TERM_PROGRAM` against a fixed list (ghostty, iTerm.app, WezTerm, vscode, ...).
  Herdr panes set `TERM_PROGRAM=herdr`, which isn't on the list, so without
  this Claude repaints and Herdr has nothing to slide. Herdr does support
  2026 (it runs on Ghostty's VT), so forcing it is safe.
- `CLAUDE_CODE_SCROLL_SPEED: "1"`: rows Claude moves per wheel report.
  Was `"2"`, which moved 2 rows per report; 1 is its minimum (0.5 also
  gives 1). How many reports one wheel notch sends is Herdr's side:
  `terminal_tui_scroll_speed` (3 x speed per notch; 0.34 = one report),
  or per program `terminal_tui_scroll_speed_by_program` in herdr-app's
  `settings.json`. A notch moves reports x rows.

Checked against Claude Code 2.1.337 by running it in a pty and logging what
it writes after each wheel report (December 2026).
