# tree-sidebar

The spaces list as one tree (port of the fork's sidebar): each space is a row, worktree
spaces hang under their main checkout, and each space's agents hang under it with
connectors. Agents get one number down the whole tree, spaces get jump numbers, and
Claude subagents and background shells show beside their agent. Drag an agent row onto another space's
card (or row) to move its tab there: the card lights up, and the tab keeps its name and follows focus
if it was shown (spaces on this computer only; the whole tab moves: splits, zoom, names). Set props in the layout
file (`content.props` of the `tree-sidebar` block); a layout reload applies them
(`dev-app do layout.switch --name ofir`; layout files do not hot-reload through symlinks).

## Props

Every prop is optional; an invalid value is reported (`tree-sidebar` warning) and the default is used.

### Rows

| Prop | Default | Meaning |
|---|---|---|
| `space_rows` | `[["status","name"],["branch","git_status"]]` | Rows of a space: a list of token lists (a flat list is one row). A token is a name or `{token, fg, bold, dim, focused:{fg,bold,dim}}`. Space tokens: `index name workspace status state_icon state_text branch git_status spacer`, and `$custom` (text from a terminal label of that name). `index` takes `format` (one `{}`, at most 16 chars). |
| `agent_rows` | `[["status","tab"]]` | Rows of an agent. Tokens: `agent_index agent_index_focused name workspace tab tab_stripped status state_icon state_text title terminal_title pane agent spacer`, `$custom`. `tab_stripped` takes `prefix` (one `{}`, at most 32 chars) and drops a leading `N\| ` from the tab name. |
| `agent_children` | `"expanded"` | `off` (agents hidden), `collapsed`, or `expanded`. |
| `show_space_status` | `true` | Show the `status` token on space rows. `false` hides it there; agent rows keep theirs. |
| `show_default_branch` | `false` | Show the branch token when it is the default branch. |

### Spacing and tree

| Prop | Default | Meaning |
|---|---|---|
| `row_gap` | `0` | Blank lines after each top-level space. |
| `subspace_row_gap` | `0` | Blank lines after each worktree subspace. |
| `row_gap_after_agents_only` | `false` | Gaps only after spaces that show their agents. |
| `group_gap` | `null` | Gap between worktree groups; `null` uses `row_gap`. |
| `compact_tree` | `true` | Compact tree layout. |
| `focused_row_style` | `"fill"` | The focused agent row: `fill` (a solid `focused_row` fill, the title in the focus color), or `fade` (the `focused_row` fill fading out to the right, the title as unfocused). |
| `focused_agent_bold` | `false` | The focused agent's title in bold |
| `space_weight`, `space_active_weight` | `700`, `700` | The font weight (100 to 900) of a main space's name, and the active one's |
| `worktree_weight`, `worktree_active_weight` | `400`, `400` | The font weight (100 to 900; 700 is bold) of a worktree space's name, and the active one's |
| `focused_row_fade` | `{ "reach": 100, "start": 0, "curve": 1, "end": 0, "edge": 0 }` | With `focused_row_style: "fade"`: `start` the percent of the row width kept solid, `reach` the percent where the fade ends, `curve` the falloff exponent (0.1 to 8; below 1 holds the color longer, above 1 drops it sooner), `end` the share of the alpha left from `reach` on (0 to 1), `edge` a solid left bar in px (0 to 8). The fill's alpha sets its strength. A bare number is the reach. |
| `worktree_spaces` | `true` | An agent that goes to work in another worktree of its space's repo (Claude's EnterWorktree, a `cd`) has its tab moved into a space for that worktree, nested under the space it came from (or into the space already open there). Detected from the program's own folder: Claude's `claude.cwd` label (published by `hooks/herdr-transcript.sh` after EnterWorktree/ExitWorktree and at each turn's end, since EnterWorktree does not chdir the process), else `hc get`'s foreground cwd; checked when its turn ends. The parent and folder are kept in the `herdr.space-meta` doc; each agent and worktree is moved once. |
| `tree_worktrees` | `{branch:"├─", last:"└─", rail:"│"}` | Connector text for worktree spaces (give only the keys to change). |
| `tree_agents` | `{branch:"├─", last:"└─", rail:"│"}` | Connector text for agents under a space. |
| `connector_width` | `2` | Width of a connector in columns. |
| `highlight_from` | `"row"` | Where the focus highlight starts: `row`, `connector`, or `after_connector`. |

### Status glyphs and links

| Prop | Default | Meaning |
|---|---|---|
| `status_glyphs` | `{}` | Per status (`blocked working done idle unknown`) a string or a list of frames (animated). Unset statuses use the built-in dots. |
| `status_animation_ms` | `120` | Frame interval of animated glyphs. |
| `glyph_font` | `"JetBrainsMono Nerd Font"` | Font of the status glyphs, so Nerd Font icons in `status_glyphs` render (same as pull-requests). |
| `fork_glyph` | `"\u{F402}"` (nf-oct-repo_forked) | Drawn dim after the name of an agent whose chat is a fork (its terminal's `claude.forked_from` label, which the transcript hook keeps on a resumed fork and removes after a `/clear`). `""` turns it off. |
| `token_link_click` | `"click"` | What opens a linked token: `click`, `off`, or modifiers such as `cmd` or `ctrl+alt`. |
| `token_link_underline` | `true` | Underline linked tokens. |

### Text sizes

`text_sizes` sets the cards style's text sizes, px at zoom 1 (6 to 40); unset keys keep these defaults:

| Key | Default | Text |
|---|---|---|
| `space`, `worktree` | `14.5`, `12.5` | A main space's name (e.g. "dotfiles"), a worktree's name |
| `space_index` | `11` | A space's jump number |
| `branch` | `10.5` | The branch and its ahead/behind counts |
| `notify` | `11.5` | The watched-command bell |
| `pr` | `11` | PR tokens |
| `summary` | `10.5` | Status counts on a folded card |
| `agent`, `agent_detail`, `agent_index` | `12.5`, `11.5`, `11` | An agent's name, what it's doing, its number |
| `activity`, `activity_mono` | `11.5`, `11` | A subagent's or shell's description; a shell's command, its `$` chip and marks |
| `activity_timing`, `activity_kind` | `10.5`, `10.5` | How long it ran; a subagent's kind pill |
| `running`, `fold` | `11.5`, `11` | The running counts beside an agent (subagents after a robot, shells after a `$`); "+N more" |
| `review` | `11` | Files left in a codediff review |
| `check` | `12` | The done / idle check icon on an agent row, in px |

### Colors

`colors` takes `#rgb`, `#rrggbb` or `#rrggbbaa` per key; unset keys derive from the theme.

| Key | Theme default |
|---|---|
| `index`, `index_focused` | `ansi4`, `ansi12` |
| `tab`, `tab_focused` | `ansi5`, `ansi13` |
| `agent_index`, `agent_index_focused` | `ansi5`, `ansi13` (an agent's number, and the focused one's; the cards style also uses them) |
| `subagent`, `subagent_focused` | `ansi3` at 65% alpha (`a6`), `ansi11` |
| `shell`, `shell_focused` | `ansi6` at 65% alpha, `ansi14` |
| `connector` | `dim` |
| `review` | `#f5c04a` |
| `pr_merged` | `#cba6f7` (the merged PR glyph) |
| `done`, `idle` | `#3fb97f`, `#3fb97f` at 65% (`a6`) (status marks) |
| `header` | `#194ca3` at 22% (`38`) (a space's header band, fading out to the right) |
| `active_border` | `index_focused` (the active space's card border) |
| `focused_row` | `tab_focused` at 10% (the focused agent's row) |
| `agent_title` | `tab_focused` at 85% (an agent's title) |
| `agent_title_focused` | `tab_focused`; with `focused_row_style: "fade"`, `agent_title` (the focused agent's title) |
| `space_title`, `space_title_active` | the theme foreground (a main space's name, and the active one's) |
| `worktree_index`, `worktree_index_active` | `index`, `index_focused` (a worktree space's number, and the active one's) |
| `worktree_title`, `worktree_title_active` | `index_focused` at 85%, and at 100% (a worktree space's name, and the active one's) |
| `header_divider` | `#6594e7` at 10% (`1a`) (the line under a header with agents) |

A space's PR tokens use the PR section's colors (the `colors` prop of the layout's `pull-requests`
block, or that mod's theme defaults), so they match it. `pr_merged` and the built-in tones apply only
when the layout has no `pull-requests` block.

### Status marks (cards style)

A working agent shows the herdr TUI's sand (45 braille frames, 80 ms, each row at its own
step); a blocked one a pulsing dot; done a filled circle-check and idle a hollow one
(`icons/check-circle-filled.svg`, `icons/check-circle-hollow.svg`). Every space's header, main or
worktree, sits on the `header` band. A card with a blocked agent glows pink. A running subagent shows the TUI's three-dot snake (160 ms), its kind
after its description; a running shell keeps the spinner. A PR whose checks are running shows a
pulsing task list (nf-oct-tasklist).

### Hover card (cards style)

Rest the pointer on an agent row for 300 ms to open a card beside it. The card shows the session's title
(Claude's `/rename` title, else its AI title, else the row's name), the last prompt you sent, the agent's last
reply ("Last turn"), and its recap when the recap is newer than that reply. With a recap, the recap
comes first and the last turn folds under it: click "Last turn" to open it (it stays open for that agent). Under a divider it shows the
status and for how long, the model and context size, and the branch and folder. Facts come from the last
512 KB of the `claude.transcript` label's file, read when the row is hovered and again only after the agent's
status changes (`peek.js`, `render/peek-card.js`). An agent without a transcript, or on another machine, gets
the title and the footer only. The card replaces the row's plain tooltip.

A forked chat's card (forked by mods/fork: "Fork chat" on the agent menu, `ctrl-b f`, or the `/fork-msg` skill)
shows "⑂ Forked from" with the chat it was forked from. A chat that has forks lists them under "⑂ N forks"
(newest first, at most 8). A green dot marks a chat that is running. Click a link to focus that chat's terminal.
If no terminal runs it, a new space opens in its folder and resumes it (`fork.open`). The lineage comes from
`~/.local/state/herdr-app/claude-forks.tsv`, which the fork's SessionStart hook writes (`lineage.js`).
Hover a link to open that chat's own card beside this one: a running chat's live agent card, or for one no
terminal runs, its title, last prompt, reply and recap from its transcript, marked "not running". That card's
own links click but open no third card.

### PR hover card (cards style)

Rest the pointer on a PR's `#N` token (on a space header or an agent row) for 300 ms to open the pull
request's card beside it. Only that token carries the card (and loses its tooltip); the other PR glyphs keep
their tooltips, and a click on `#N` still opens the PR. Sections: title, `#N`, state, author and age; checks
with the failing or running names; review and threads; the description's excerpt; diff size; reviewers; the
latest unresolved review comment; and the agents on the PR's branch. Click an agent to focus it; with no agent
but a space on that branch, the space is listed and a click selects it. Sections the data lacks are left out.
The card and the agent card share one hover controller, so at most one is open; a press closes it.

### Dismissing hover cards

Every hover card (agent, space, PR, "+N more" and its inner agent cards) closes on: a left or right press on a row,
space or PR (on mouse down, `closeCards()` in `main.js`); choosing an agent, space, tab or forked chat inside a card;
and any key press in the app, shortcuts included, a lone modifier excepted. Copy rows and "Last turn" keep the card
open (the card swallows a left press, so it never reaches the row under it). `hover.js` remembers every row under
the pointer then (a PR's `#N` lies inside its space's or agent's row): each stays closed until the pointer leaves
it and comes back, so a nudge of the mouse while typing does not reopen a card. Keys come from the fork's `herdr.nextKeyPress?.()` (a one-shot promise,
asked for when the pointer enters a row, one wait per mod, `keyDismiss` in `hover.js`); on an older app it is absent
and only the click half works.

Data: the `herdr.pull-requests` doc the pull-requests mod writes (body, diff size, reviewers and comment come from
its details poll, so a PR may lack them until its next details fetch). Colors follow the layout's pull-requests
block `colors`. Who works on a branch is built from the git checks and also published as the shared value
`tree-sidebar.branch-agents` (`{ branch: { agents, spaces } }`) for the pull-requests panel's card.

`pr-card.js`, `pr-peek.js` and `hover.js` are byte-identical copies of the files in `../pull-requests/`
(`pull-requests/test/pr-card-sync.test.js` enforces it): change both together.

### Subagents and transcripts

| Prop | Default | Meaning |
|---|---|---|
| `subagent_linger_ms` | `30000` | How long a finished subagent stays listed. |
| `subagent_fold` | `10` | Subagent rows shown before folding the rest. |
| `subagent_max_depth` | `6` | Deepest subagent nesting shown. |
| `transcript_debounce_ms` | `250` | Wait after a transcript change before reading it. |
| `transcript_chunk_bytes` | `4194304` | Largest chunk read from a transcript (min 1024). |

## Groups

Inside a machine's section, spaces can be kept in named groups (kept in the `herdr.space-meta` doc, `groups` and
`spaces[id].group`; `groups.js`). A machine with no groups looks as it always did.

- **Headers.** A group's header looks like the machine's: name, `+`, chevron. Spaces with no group sit under an
  **Ungrouped** header, shown only once the machine has a group. Its `+` makes a plain new space. A worktree space
  follows its root space's group.
- **`+`.** Runs `space.new` on the group's machine; the next new space there (within 5 s) joins the group.
- **Collapse.** The chevron or a click on the header hides the group's spaces; the header then shows its agents'
  status counts. Kept per window in `localStorage["groups.collapsed"]`, like `machines.folded`. On the rail a group is
  a cell with its initial (or its number); click it to collapse.
- **Numbers.** An open group's header takes no jump number; its spaces are numbered as usual. A collapsed group takes
  one slot, and its spaces and agents give up theirs. Jumping to that number **peeks**: the group opens, its first
  space is focused, and the group collapses again once the focused space is outside it. Clicking the header or
  chevron while peeked opens it for good.
- **Minimize.** A minimized group (shared across windows) fades out into a "+N more groups" row ending its machine's
  section; hover it to list the hidden groups, each with Restore. A minimized group and everything in it take no
  numbers. `tree-sidebar.toggle-group-minimize:<group id>` minimizes or restores one (for menus).
- **Group menu.** Right-click a group header (term-menu's `group` menu): New group, Rename, Minimize or Restore,
  Delete. Delete sends the group's spaces to Ungrouped and closes nothing. On the Ungrouped header only New group is
  offered. New group and Rename ask for a name in the small dialog of `mods/group-name` (OK or Enter, Cancel or Esc; an
  empty name is refused), which answers with `tree-sidebar.group-named:<json>`.
- **Move a space.** The space menu's "Move to group ›" opens a second popup (term-menu `group-pick`): the groups of the
  space's own machine, "Ungrouped" and "New group…" (names the group, then moves the space into it). Or drag the
  space onto a group header (it lights up; headers of another machine's section do not). A space moves with its whole
  family: its root and every worktree nested under it keep their nesting and land together as the group's last spaces.
  Only a root's group is read: a worktree space follows its root, and the one tree-sidebar makes for a worktree
  joins its parent's group with no `group` entry of its own.
- **Move an agent.** Drag an agent row onto a group header (this computer only). Its whole tab goes to the group's
  space for the agent's folder, as that space's last tab. When the group has no space for that folder, one is made
  there (`space.new`, not focused), joins the group, takes the tab, and its own shell tab is closed.
- **Handlers for menus** (`tree-sidebar.<cmd>:<arg>`): `new-group:<machine>` (empty: this computer),
  `new-group-for:<space id>` (new group, then move the space in), `rename-group:<group id>`, `delete-group:<group id>`,
  `move-to-group:<space id>:<group id>` (empty group id: Ungrouped), `toggle-group-minimize:<group id>`,
  `group-named:<json>`.
- **Commands** (bind in `keys.json`, none are bound by default). They act on the focused space (an agent's space
  counts): `tree-sidebar.new-group` (on the space's machine), `move-space-to-group` (opens "Move to group ›"),
  `toggle-group-collapse` and `toggle-group-minimize` (its group's; nothing in Ungrouped).

## Chats

The sidebar header's switch (Spaces | Chats, `sidebar-header`) sets the shared value `tree-sidebar.mode`
(`"spaces"` default, `"chats"`); tree-sidebar reads it each render and keeps it in its own store, so the choice
survives a restart. `tree-sidebar.toggle-mode` switches it from the keyboard (`cmd-shift-c` in `keys.json`).
The narrow rail always shows Spaces.

Chats mode lists conversations, not spaces, from the shared model (`agent-model/conversations.js` `build()`):
running agents joined to fr's closed sessions (last 14 days, behind "Show N more", 10 at a time; "Show less" folds them again)
by the terminal's `session`. One card per machine group, drawn like a space card: Pinned (`pins`), a card per
repo (`repo`), your groups (`mine`), Archived (`fr`), and the cards of a machine that is away greyed (`offline`).
A header band has the name and kind tag; a folded card (minimized group, Archived) reads "2 running · 3 closed";
rows have a filled status mark and their ctrl+N number when running, a hollow dimmed mark and no number when
closed; forks and nested chats hang on elbows.

- **Numbers.** Running chats are numbered 1–10 in list order; `ctrl-N` (`tree-sidebar.agent-N`) and `agent.next`
  follow them while Chats is shown.
- **Click** a running chat to focus it; a closed one resumes: a new tab in the open space for its folder, else a new
  space (`resume.js` `plan()`). When its worktree folder is gone, a dialog (`chat-dialog`) asks where the branch
  should point (`worktreePlan()`), recreates the worktree and resumes in a new space under the repo's space.
- **Hover card.** Rest on a row: title, number, status, machine, space and tab (the row does not show them), branch,
  folder, model, messages, fork origin, the last prompt and reply (running local Claude chats), and the actions Open
  or Resume, Pin, Rename, Move…, Archive.
- **Menus.** Right-click a row (term-menu `chat`: the same actions, Move to group ›) or a card header (`chat-group`:
  New group, Rename, Minimize/Restore, Move up/down, Delete). Renaming an automatic repo group makes it yours.
- **Drag** a row: onto the right third of another row to nest it, onto the rest of a row to take its place (or unnest),
  onto a card header to move it into that group. Across machines, or from a chat with no session, nothing drops.
  The drag state is `drag.js`, shared with Spaces (`targets()` and the drop are the mode's).
- **Archive.** Writes the mark, then closes the pane (a tab's last pane closes the tab, a space's last tab the
  space); while the agent is working or blocked a dialog asks "Archive and close" first. A running chat always shows in
  its group even when marked archived, and resuming one clears the mark.
- **Show more / Show less.** A repo or group card starts with its closed chats hidden behind "Show N more"; each click
  reveals 10 more (newest first). While any closed chat is revealed the card also ends with "Show less", which hides
  them all again (the model's `less` row; the view sets `chatsMore[cardId]` to 0). Running chats always show.
- **Card search.** Repo and user-group cards have a search button in their header (cards with a `scope`; Pinned and
  Archived have none). It opens the resume dialog (`mods/resume`, props `{ scope, machine }`) limited to the card: a repo
  card to its repo with its worktrees, a user group to the repos of its chats, on the card's machine and with no
  14-day limit. The scope shows as a chip (repo names, `+N` for repos beyond the 8 searched) removed by its × or by
  backspace in the empty box, after which the search covers everything. The header's search (no scope) is the same dialog
  unscoped.
- **New chat.** The header's + in Chats mode (`tree-sidebar.new-chat`) and a card's + open the New space dialog in
  chat mode (`mods/new-space`, props `{ mode: "chat", folder, machine }`): titled "New chat", "What should it do?"
  first and focused, agent tiles only. The folder is the focused chat's (header) or the card's repo (a group: its newest
  chat's folder). Create puts the agent in a new tab of the open space for that folder, else a new space; the branch
  switch still makes a worktree and its space. Spaces mode's + opens the plain New space dialog.
- **Next / previous chat.** In Chats mode `next-agent` / `prev-agent` (`ctrl-.` / `ctrl-,`) and `next-entry` /
  `prev-entry` focus the next or previous running chat of an online machine in list order (all of them, not only the
  ten numbered), wrapping, and scroll it into view; with no running chat focused, next is the first and previous the
  last. Spaces mode is unchanged.
- **Card strip and tab keys.** In Chats mode the sidebar publishes `tree-sidebar.card-strip` (shared state, written only
  when it changes; null in Spaces mode): the running, online chats of the card holding the focused chat
  (`{ card, chats: [{ id, index, title, status, terminal, worktree }], terminal, focus }`), which `tab-status` draws as
  pills. The tab keys that pick and step those pills are `tab-status` commands (see its README), so they work with the
  sidebar hidden. `chat-menu:<row id>` opens a chat's menu (a pill's right-click). With the sidebar folded to its rail
  the strip is not refreshed.
- **Following focus.** When focus moves to a chat, the list scrolls to its card; one already in view stays put. A chat
  with no row drawn (a folded card, behind "show more") leaves the list where it is.
- **Data.** fr per machine once a minute while Chats is shown (a refresh, then `date:<14d`), the fork lineage and the
  `herdr.conversations` document (`docs/documents.md`) through that machine's core; the last answers are kept
  per machine for when it is away. Every write is a compare-and-set of the `conversations-doc.js` writers.
- **Pins.** The first Chats run on each machine moves `herdr.pinned` terminal labels into the document
  (`migrated.pins`), once; the labels stay and are no longer read here.
- **Handlers** (`tree-sidebar.<cmd>`): `toggle-mode`, `new-chat`, `fold-machine:<name>`,
  `chat-action:<json>` (`{ a: "open" | "resume" | "pin" | "unpin" | "rename" | "move" | "archive" | "unarchive" | ..., r: row id, c: card id }`,
  what the menus and dialogs send).

Files: `chats-view.js` (the view's Chats methods), `chats-model.js`, `chats-data.js`, `chats-drag.js`, `drag.js`,
`render/chat-card.js`. Tests are in `test/`: `bun test`.

## Keys

The bindings live in `.local/keys.json` (shared into the installed home as `~/.config/herdr-app/keys.json`).
A mod command is `tree-sidebar.<name>`.

| Key | Action |
|---|---|
| `ctrl-alt-1` ... `ctrl-alt-9`, `ctrl-alt-0` | `tree-sidebar.space-1` ... `space-9`, `space-0` (the tenth space), following the displayed jump numbers |
| `ctrl-1` ... `ctrl-9`, `ctrl-0` | `tree-sidebar.agent-1` ... `agent-9`, `agent-0` (the numbered agents in the tree; in Chats mode the numbered running chats, see Chats) |
| `cmd-shift-c` | `tree-sidebar.toggle-mode` (Spaces / Chats) |
| `ctrl-.` / `ctrl-,` | `tree-sidebar.next-agent` / `prev-agent` (agents only, space rows skipped; in Chats mode the next / previous running chat, wrapping) |
| `ctrl-alt-.` / `ctrl-alt-,` | `space.next` / `space.prev` |
| `ctrl-shift-.` / `ctrl-shift-,` | `tree-sidebar.move-space-down` / `move-space-up` (the focused space and its worktree group, even from one of its agents) |
| `alt-1` ... `alt-9`, `alt-0`; `cmd-1` ... `cmd-9` | `tab-status.tab-1` ... `tab-9`, `tab-0` (the tenth pill or tab) |
| `alt-.` / `alt-,`, `ctrl-tab` / `ctrl-shift-tab`, `cmd-shift-]` / `cmd-shift-[` | `tab-status.next-tab` / `prev-tab` |
| `ctrl-b -` | `tree-sidebar.toggle-skip` (leave the current space out of the jump numbers; its agents lose their numbers too) |
| `ctrl-b a` | `tree-sidebar.toggle-subagents` |
| unbound | `next-entry`, `prev-entry` (step over spaces and agents; in Chats mode the same as next / prev-agent), `move-up`, `move-down` (reorder), `toggle-history`, `new-group`, `move-space-to-group`, `toggle-group-collapse`, `toggle-group-minimize` |

`ctrl-b` as a prefix is a two-keystroke binding, so a program in the terminal no longer receives a plain `ctrl-b`
(tmux, readline). The shipped `ctrl-1..9` space jumps are replaced: `ctrl-1..9` now focus agents.

## Files

`main.js` (view, commands, activity wiring), `chats-view.js`, `chats-model.js`, `chats-data.js`, `chats-drag.js`, `drag.js`, `props.js` (defaults, validation), `tokens.js`, `tree.js`,
`numbering.js`, `commands.js`, `groups.js`, `glyphs.js` (shared with tab-status), `claude.js`, `shells.js`, `activity.js`,
`reader.js`, `doc.js`, `peek.js`, `lineage.js`, `render/`. See `UPSTREAM.md`. Tests: `make test-mods`.

## Review progress

A codediff review open in a space gets a row in its card, like an agent's: the pane's name (else
its named tab's, else "Review") and the files viewed of all, `5/8` in the `review` color, or a green check
once every file is viewed. Click it to focus that pane. Any terminal with the labels
`codediff.left` and `codediff.total` counts, whatever runs there (the koala config sets them from
codediff.nvim); when it is an agent, the count goes on that agent's row instead. Try it by hand
with `hc label $HC_TERMINAL_ID codediff.left=3 codediff.total=8`; `codediff.left=` and
`codediff.total=` remove it.
