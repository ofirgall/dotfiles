# tab-status

The shipped tab bar (select, rename, drag, wheel, side-panel buttons; no close button: middle click or the right-click menu closes a tab; a
sidebar icon at its start while the sidebar is hidden or folded to the rail, which brings it back) plus each tab's most
urgent agent status: a glyph in the label and a 2 px status-colored line along the tab's bottom (fork
`ui.tab_status`). Tabs are quiet: no borders, and the selected tab's soft fill is one pill that slides
(and resizes) to the next tab selected; moved tabs slide to their new place (`flip.js`). Names share the bar: whole while every tab fits, else long names are cut at the widest common width that fits, never under 100 px, and past that the bar scrolls (`fit.js`). Urgency is blocked > working > done > idle, computed from `agents()` per tab
(kept sub-agents are ignored). It is not `tab.status`, whose order differs. A tab with no agent
looks as before.

## Chats mode

While the sidebar is in Chats mode (`tree-sidebar.mode`) and `tree-sidebar.card-strip` holds the focused chat's card, the bar
draws one pill per running chat of that card instead of the space's tabs (`strip.js`, pure): the same look as a tab (slide
pill, status mark and line), its place in the strip (from 1), its title and a dim `⑂` for a worktree chat. Click opens
the chat (`agent.focus`), right-click opens its chat menu (`tree-sidebar.chat-menu:<id>`); no drag or middle-click close.
A chat's shells (the tabs of its space that run no chat of the card): the selected chat's follow its pill as tabs of
their own (number, icon, name, status; click selects, right-click is the tab menu), numbered on in order so the tab keys
and `alt`/`cmd`-N reach them; the other chats show theirs as a count and a tabs mark at the end of the pill, which lists
them (`term-menu` `tab-list`). Shell pills open and close animated: each grows from nothing as its chat is
selected and shrinks away (still drawn, inert, `LEAVE_MS`) as another is (`withLeaving`). With a shell focused the last strip stays, its chat selected. Easymotion targets are
`agent:<terminal>` for chat pills and `tab:<id>` for shell pills. Spaces mode, or a focused terminal that is neither a listed
chat nor a shell of one's space: the tabs.

With the sidebar hidden or collapsed `tree-sidebar` publishes nothing new, so the bar keeps the card it last drew: focus
moving to another of its chats or their shells keeps the pills, with that one selected, and ended chats are dropped.
Titles, order and new chats are as of the last draw; another card needs the sidebar shown.

## Tab keys

The tab keys (`keys.json`) are handled here, as the tab bar stays on screen with the sidebar hidden. They pick what the bar
numbers, pills or else the space's tabs (`keys.js`, pure); the pills are computed when the key is pressed.

| Command (`tab-status.`) | Keys | Does |
|---|---|---|
| `tab-1` to `tab-9` | `alt`-N, `cmd`-N | The Nth pill (a chat gets focus, a shell its tab selected), else the space's Nth tab. No Nth pill: nothing. |
| `tab-0` | `alt-0` | The same for the tenth. |
| `next-tab` | `alt-.`, `ctrl-tab`, `cmd-shift-]` | The next pill, else the next tab, wrapping. |
| `prev-tab` | `alt-,`, `ctrl-shift-tab`, `cmd-shift-[` | The previous one. |

## Props

| Prop | Default | Meaning |
|---|---|---|
| `status_glyphs` | `{}` | Per status (`blocked working done idle unknown`) a string or a list of frames. Defaults: `●` for blocked/working/done, `○` idle, `·` unknown. A list animates natively (`.frames`). |
| `glyph_font` | `"JetBrainsMono Nerd Font"` | Font of the status glyph, so Nerd Font icons in `status_glyphs` render. |
| `status_animation_ms` | `120` | Frame interval for animated glyphs (minimum 16). |

A glyph ending in `.svg` is drawn as an icon from that path (from the app root) in the status color.
| `glyph_position` | `"before"` | `"before"` or `"after"` the tab name. |
| `status_colors` | `{}` | Per status hex color. Unset statuses use the theme's `blocked/working/done/idle`. |
| `inactive_dim` | `0` | Percent (0-100) that inactive tabs' status color (mark and line) fades toward the bar's color. |
| `active_fill` | the foreground at 7.5% | The selected tab's fill, `#rrggbb` or `#rrggbbaa`. |
| `glyph_size` | `12` | The size in px (6 to 24) of a status glyph given as an `.svg` path |
| `fork_glyph` | `"\u{F402}"` (nf-oct-repo_forked) | Drawn dim after the program icon of a tab whose agent is a forked chat (its terminal's `claude.forked_from` label). `""` turns it off. |
| `review_color` | `"#f5c04a"` | A codediff review's icon (in place of the program's) and files viewed of all (`5/8`, after the tab's name), shown while a terminal in it has the `codediff.left` / `codediff.total` labels; a green check once every file is viewed. |

`ofir` layout: the TUI's sand for working (45 braille frames, 80 ms), a Nerd Font blocked glyph, and a filled and a hollow check (`icons/check-filled.svg`, `icons/check-hollow.svg`) for done and idle, and `ui.tab_status` colors with `inactive_dim: 42`.

Example: `{"glyph_position": "after", "inactive_dim": 42, "status_colors": {"blocked": "#cf1313", "working": "#fa7900", "done": "#1e88ff", "idle": "#5CB317"}}`

## Files

`main.js` (tabs copy, label content changed), `status.js` (pure: per-tab selection, props, colors),
`glyphs.js` (byte-identical copy of `tree-sidebar/glyphs.js`; never edit it here).
`strip.js` (pure: which pills and which tabs fold).
`keys.js` (pure: the tab key commands to app commands).
`flip.js` (byte-identical copy of `tree-sidebar/flip.js`: reorder slides and the pill's place; never edit it here). Tests: `bun test`
(`make test-mods`).
