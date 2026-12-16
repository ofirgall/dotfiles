# herdr-app package: why some settings are set

`settings.json` is JSON and can't hold comments, so the reasons live here.
(`AGENTS.md` in this folder is a link to the app's own guide, which the app
rewrites on every start: don't put notes there.) This file isn't linked
anywhere (it's not in `package.toml`).

## New spaces start `ai`

- `on_new_space: "ai"`: a new space's first terminal runs `ai` (the zsh
  function in my-zsh-conf: `kv --ai`), then drops to the shell when it ends.
  Only for spaces made with nothing to run (`space.new` without `argv`: the
  + button, the picker, navigator, a worktree opened from ez-worktree or the
  sidebar). resume and ez-worktree's "first tab" pass their own `argv`, and
  remote spaces start a plain shell. Empty or unset: a plain shell. Needs herdr-app
  d61a364 or later; an older build ignores the key.
- The New space dialog (mods/new-space: the sidebar's +, a machine's + and its
  "New space there" row) shows this as its default tile, "AI". With an empty
  "What should it do?" box it still runs on_new_space (no `argv`); with text it
  runs programs.json's `ai` entry (`kv --ai --prompt`) with the text as `task`.
  ⌘N and the rail's small + stay a plain `space.new`.

## Wheel speed in programs that take the wheel

How far one mouse wheel notch scrolls a program = wheel reports Herdr sends ×
what the program does per report. On macOS a notch sends 3 × speed reports,
whole reports only, with the fraction carried to the next notch:
0.34 → 1 report a notch, 0.67 → 2, 1 → 3; 0.1 → 1 every 3-4 notches.

- `terminal_tui_scroll_speed: 0.34`: one wheel report a notch for every
  program that takes the wheel (mouse reporting or the alternate screen).
  Anything below 0.34 makes some notches send nothing (it was 0.1: one
  report every 3-4 notches, so scrolling stalled, then jumped). How far a
  report goes is each program's own setting, so Herdr stays at one notch,
  one report:
  - Claude Code: 1 row (`CLAUDE_CODE_SCROLL_SPEED: "1"` in the claude
    package; see its AGENTS.md), slid into place by Herdr instead of jumping.
  - nvim: 1 line (`mousescroll = 'ver:1,hor:6'` in KoalaConfig's
    `lua/config/options.lua`; nvim's default is 3). nvim already wraps its
    redraws in synchronized output (`termsync`, on by default), because
    Herdr answers its `CSI ?2026$p` query with `?2026;2$y`.
  - less, man (arrow keys on the alternate screen): 1 line.

  On a touchpad there are no notches: one report per (cell height / speed)
  of finger travel, about 3 rows at 0.34. If a TUI feels too fast there,
  slow that program alone rather than lowering this again.
- `terminal_tui_scroll_speed_by_program` (unset): a program's own speed,
  by its `programs.json` key (`claude` matches `claude` and `claude-code`;
  `cswap run` execs claude, so it's matched too), else its process name.
  `{"nvim": 0.67}` would send nvim 2 reports a notch.

`terminal_tui_scroll_speed_by_program` needs herdr-app from December 2026 on;
an older build ignores the key, and drops it if it rewrites settings.json.
