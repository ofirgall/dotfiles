# Design

## Context

What exists today, as read from the code:

- **The `+` controls.** All run a bare `space.new`:
  - `mods/sidebar-header/main.js` `space-new`: the `+` in the sidebar's top row, beside the Herdr logo. No machine.
  - `mods/tree-sidebar/main.js` `machine-add-<m>` (about line 1503): the `+` on each machine header, `space.new {machine}`.
  - `mods/tree-sidebar/main.js` `machine-new-<m>`: the "New space there" row a machine with no spaces shows, the same control as that machine's `+`. It opens the dialog too (decided after review).
  - The rail's `+` in tree-sidebar, and `cmd-n` / `ctrl-b ctrl-n`. These stay as they are.
- **Prior art for the framework: `mods/resume`.** `mod.json` is `{ "place": "none", "title": "Resume", "overlay": { "kind": "dialog", … } }`. `main.js` draws with `Input`, chips, a virtual list and a preview. `model.js` holds every pure decision (`searchArgs`, `parseSessions`, `plan`) and is tested with `bun test`. The data comes from an external CLI, `fr --json`. A module-level cache makes a reopened dialog full at once.
- **Prior art for the content.** The shipped `new-menu` (the tab bar's `+`) lists Terminal and `knownAgents()`. `mods/ez-worktree` makes worktree spaces through ez: `ez session new <branch> -r <repo> --json`, with `--background` and `--on-create herdr` when no first tab is asked, and falls back to plain `git worktree` for repos ez does not know. `mods/navigator` lists folders from spaces, zoxide and project roots.
- **ez** (`~/workspace/personal/koala-monorepo/ez-workspaces`) already has `ez repo list --json` (`id`, `name`, `path`, `is_git`, `default_branch`, `remote_url`, `labels`; 26 repos in about 35 ms here), `ez session list [--all] --json`, `ez session new --json [--background]`, `ez job list --json`, workspace roots in its config, and a `last_accessed` time per repo that the JSON does not expose.

The requirements are in `specs/herdr-new-space-popup/spec.md`.

## Goals / Non-Goals

**Goals:**
- One screen, reachable from the top `+` and each machine's `+`, that offers everything a new space can be.
- A newcomer can make a useful space with the mouse alone, without knowing any herdr word besides "space".
- Opening the dialog and clicking Create gives exactly what the `+` gives today.
- Every pure decision lives in `model.js` and is tested. `main.js` draws and runs.
- The dialog never depends on ez to make a plain space.

**Non-Goals:**
- Replacing the tab bar's `+` menu, the navigator, the resume dialog or the worktree dialog. The dialog links to them.
- Changing `cmd-n` or the rail's `+`.
- Forking a chat (it needs an existing chat, so it is not a way to start).
- Editing machines, layouts, programs or ez's repo registry from the dialog (beyond registering a repo the first time a branch is made in it).
- A web UI (see "Rejected: a web page").

## Feature inventory

Everything that making a space can do today, where it lives, and what the dialog does with it. The order is the order a newcomer needs them in.

| # | Feature | Today | In the dialog |
|---|---------|-------|---------------|
| 1 | **What runs**: an agent or a shell | `on_new_space` (`ai`) when nothing is asked, local only; `space.new {argv}`; `knownAgents({on})` lists installed agents with name and icon | **Primary.** Tiles: the default agent first, then Terminal, then each installed agent. Preselected: the default agent (D4) |
| 2 | **Where**: the folder its terminals start in | `space.new {folder}`; default is the focused terminal's folder. Folders come from the navigator, `view.json` `recent`, and ez's repos and workspace roots | **Primary.** Project cards from ez and from spaces, one search field, and **Browse…** (`pickFolder`). Preselected: the focused terminal's folder |
| 3 | **Create** | `space.new`; `focus: false` makes it in the background | **Primary.** One big button, and **Start** on each card. "Open in the background" under More options |
| 4 | **A new branch**: a worktree as its own space | `mods/ez-worktree`: an ez session for repos ez knows, plain git otherwise. The sidebar nests the space under its repo | **Secondary.** A switch "Work on a new branch", shown when the folder is a git repo. It reveals a branch field and the repo's branches as chips. Creating runs `ez session new` |
| 5 | **First message**: what the agent should do | `space.new {task}`, only with `argv` | **Secondary.** A text box "What should it do? (optional)". Disabled, with a hover reason, for Terminal, and for a default that is a shell line (`ai`) unless `programs.json` declares that line as an agent with a `run` (D4), since `task` needs an `argv` agent |
| 6 | **Machine**: where the space lives | `space.new {machine}`; `machines()`; the machine header `+`; `machine-add` | **Secondary.** Chips in the header, shown only when there is a remote machine. A machine's `+` preselects it |
| 7 | **Name** | `space.new {name}`; unnamed spaces are called after their repo or folder | **More options.** A field whose placeholder is the name it would get |
| 8 | **First tab's name** | `space.new {tab}` | **More options.** A field, empty by default |
| 9 | **Resume a past chat** | `mods/resume` (`ctrl-b r`) | **Footer link.** Closes the dialog and runs `mod.open resume` |
| 10 | **Open an existing worktree** | `ez-worktree` with `action: "open"` | **Footer link**, enabled when the folder is a git repo |
| 11 | **Add a machine** | `machine-add` dialog | A `+` chip after the machine chips |
| - | Fork a chat, history, layouts | need a running chat, or are not creation | Left out |
| - | Sidebar groups | proposed in `herdr-app-sidebar-groups`, not built | Left out. When groups exist, a group `+` can pass its group as a prop |

## UX

### The dialog

A centered dialog, 760 × 600 px at zoom 1, set in `mod.json`'s overlay (the window is about 1375 × 860 at the owner's zoom 1.1). The app dims the window behind and draws the frame (popover background, border, 8 px corners, shadow). Esc and a click beside it close it, as for every mod dialog.

```
┌──────────────────────────────────────────────────────────────────────────┐
│  New space              ( 🖥 This computer ) ( ☁ devbox ) ( + )    [ ✕ ] │ 44
├──────────────────────────────────────────────────────────────────────────┤
│  1  What do you want to run?                                             │ 24
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐     │
│  │ ✦            │ │ >_           │ │ ✺            │ │ ◎            │     │ 72
│  │ AI  default  │ │ Terminal     │ │ Claude Code  │ │ Codex        │     │
│  └━━━━━━━━━━━━━━┘ └──────────────┘ └──────────────┘ └──────────────┘     │
│                                                                          │
│  2  Where?                                                               │ 24
│  ┌──────────────────────────────────────────────────────┐ ┌───────────┐  │
│  │ 🔍 Search projects, or paste a folder                │ │ Browse…   │  │ 36
│  └──────────────────────────────────────────────────────┘ └───────────┘  │
│  ┌━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┐ ┌─────────────────────────────────┐ │
│  ┃ dotfiles        master  Start ▸ ┃ │ herdr-app       master  Start ▸ │ │ 52
│  ┃ ~/dotfiles        here · open   ┃ │ ~/workspace/personal/herdr-app  │ │
│  └━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┘ └─────────────────────────────────┘ │
│  ┌─────────────────────────────────┐ ┌─────────────────────────────────┐ │
│  │ atlas             main  Start ▸ │ │ koala-monorepo    main  Start ▸ │▒│
│  │ ~/workspace/work/atlas    open  │ │ ~/workspace/personal/koala-mo…  │▒│
│  └─────────────────────────────────┘ └─────────────────────────────────┘ │
│  ┌─────────────────────────────────┐ ┌─────────────────────────────────┐ │
│  │ dotrobot        master  Start ▸ │ │ agents-status     main  Start ▸ │ │
│  │ ~/workspace/personal/dotrobot   │ │ ~/agents-status                 │ │
│  └─────────────────────────────────┘ └─────────────────────────────────┘ │
│                                                                          │
│  [○ ] Work on a new branch       ▸ More options                          │ 32
├──────────────────────────────────────────────────────────────────────────┤
│  Resume a past chat…   Open an existing worktree…       [ Create space ] │ 52
└──────────────────────────────────────────────────────────────────────────┘
   760 wide. Right column: row heights in px. ━ marks the selected item.
   ▒ is the card list's scrollbar: the list scrolls, the rest stays put.
```

### What it is built from

Everything is in `gpui-kit.d.ts` and used by a mod here already:

| Part | Built with |
|------|------------|
| Tiles, cards, chips, buttons | `div()` / `h_flex()` / `v_flex()` with `.id()`, `.on_click()`, `.hover()`, `.cursor_pointer()`, `.tooltip()`; chips as in resume's `chip()` |
| Tiles row | `h_flex().flex_wrap()`: a second row when more than four agents are installed |
| Card list | a plain `overflow_y_scroll` column of rows, two cards a row, with a `Scrollbar` and a `ScrollHandle` (as `ez-worktree`'s list). Not `v_virtual_list`: its rows cannot carry their own click handlers (`on_item_click` gets only the row's key), so a row of two cards, each with a **Start**, cannot tell which was pressed. A few dozen cards need no virtualizing |
| Search, branch, name fields | `InputState` + `Input` (`on("change")`, `on("submit")`) |
| First message | `TextareaState` (`rows: 2`) |
| Switch, checkbox | `Switch`, `Checkbox` from `gpui-base`, styled |
| Icons | `svg()` / `image()` with each agent's `icon` from `knownAgents()` |
| Double-click | `click_count` on the click event |
| Spinner | `.frames([...], 90)`, never a timer |
| Folder picker | `pickFolder({ prompt: "Choose" })` |

What gpui-kit does not give, and what the design does instead:
- **No hover-revealed children without a redraw.** **Start** is always drawn on each card, dim, and brightens with the card's `.hover()` style. It is also easier to discover.
- **No drop-down completion.** There is one search field that filters the card list. A pasted or typed path that exists becomes the first card ("Use this folder").
- **No rich tooltips.** `.tooltip()` takes one line of text, so each explanation is one sentence.

### Rules for a newcomer and a mouse

- **Defaults make one click enough.** On open: the default agent tile, the focused terminal's folder (home if there is none) as the first and selected card, the `+`'s machine, no branch. **Create space** is enabled from the first frame.
- **One-click start from a card.** **Start** on a card creates at once with the selected tile. Clicking elsewhere on the card selects it; double-clicking creates.
- **Click targets.** Tiles are 150 × 72, cards 340 × 52, buttons and chips at least 32 px tall, the close button 32 × 32. The whole tile or card is the target.
- **Nothing needs a key.** Search is optional (cards and Browse… cover it). The branch field comes prefilled with a name to accept, and existing branches are chips.
- **Hover help on every control**, in plain words: the default tile says "Runs `ai`, your default for new spaces"; a disabled first-message box says why; the branch switch says "Makes a separate copy of the project for this branch, so other work is not disturbed".
- **Plain words.** "New space", "What do you want to run?", "Where?", "Work on a new branch". The words worktree, session, ez and argv appear only in tooltips and the footer link.
- **Numbered steps** (1, 2) show the order without a wizard: everything is on one screen.
- **Keyboard, as a bonus.** The search field has focus on open. Enter creates. Esc closes. ↑/↓ (ctrl-p/ctrl-n) move the selected card. Tab / shift-tab move the selected tile, as they move the agent in resume. `cmd-o` is Browse…. `cmd-b` toggles the branch switch.

### States

**Default.** As drawn above. The list is drawn at once from the last list the mod saw (a module cache, as in resume), then replaced when ez answers.

**Loading, first open.** The tiles show the default and Terminal, and the card list shows the focused folder and the open spaces, which need no command. A dim line under the list says "Loading your projects…" until ez answers.

**Searching.** Typing filters the cards by name and path, ranked as the navigator ranks. Projects that ez finds under its workspace roots but has not registered join the results, marked "not opened yet":

```
│  ┌──────────────────────────────────────────────────────┐ ┌───────────┐  │
│  │ 🔍 herd|                                             │ │ Browse…   │  │
│  └──────────────────────────────────────────────────────┘ └───────────┘  │
│  ┌━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┐ ┌─────────────────────────────────┐ │
│  ┃ herdr-app       master  Start ▸ ┃ │ herdr             main  Start ▸ │ │
│  ┃ ~/workspace/personal/herdr-app  ┃ │ ~/workspace/personal/herdr      │ │
│  └━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┘ └─────────────────────────────────┘ │
│  ┌─────────────────────────────────┐                                     │
│  │ herdr-zig               Start ▸ │                                     │
│  │ ~/workspace/work/herdr-zig  not opened yet                            │
│  └─────────────────────────────────┘                                     │
```

The first result is selected, so Enter creates there. A typed path (`/…` or `~/…`) that exists shows as the first card, "Use this folder". No result at all shows one dashed card: "Nothing found. Choose a folder…", which opens Browse….

**Browse….** The system folder picker opens. The chosen folder becomes the first card, selected, and the search field is cleared. Browse… is not drawn for a remote machine (the picker is local only).

**No projects** (a fresh install, or no ez): the cards are the focused folder and home, then one dashed card "Choose a folder…".

**Choosing what runs.** Agents that are not installed are not listed. While the installed check runs, the last known list shows (shared state, as `new-menu` keeps it). If the check fails, only the default and Terminal show, with a dim line "Could not check installed agents". Picking an agent that takes a first message shows the box under the tiles, and the card list gives up one row:

```
│  ┌──────────────────────────────────────────────────────────────────┐    │
│  │ What should it do? (optional)                                    │    │ 56
│  └──────────────────────────────────────────────────────────────────┘    │
```

**A new branch.** The switch is drawn only when the selected folder is a git repo. On, the card list shrinks to one row (the selected card) and this takes its place:

```
│  [ ●] Work on a new branch                                               │
│  ┌──────────────────────────────────────┐  from  master                  │
│  │ ⎇ my-feature|                        │                                │ 36
│  └──────────────────────────────────────┘                                │
│  Or continue one:                                                        │
│  ( feat-DR-8838 ) ( fix-login · open ) ( chore-deps ) ( test-for-ez )    │ 32
```

The field takes a new name or an existing branch. The chips are the repo's branches, most recently committed first, in a wrapping row of at most two lines. A chip whose branch already has a checkout is marked "open" (a space shows it) or "has a folder", and creating goes to that checkout instead of making another. The Create button reads **Create branch and space**. An invalid branch name marks the field and disables the button.

**More options.** Expands in place above the footer, and the card list gives up the room: Name (placeholder: the name it would get), First tab's name, and a checkbox "Open in the background".

**A remote machine.** Chosen by its chip, or preselected by that machine's `+`:

```
│  New space              ( 🖥 This computer ) (━☁ devbox━) ( + )    [ ✕ ] │
│  …                                                                       │
│  2  Where on devbox?                                                     │
│  ┌───────────────────────────────────────────────────────────────────┐   │
│  │ 🔍 Search projects on devbox, or paste a folder                   │   │
│  └───────────────────────────────────────────────────────────────────┘   │
```

Tiles reload for that machine (`knownAgents({on})`). The default tile is that machine's first installed agent, since `on_new_space` is local only (D4). Cards come from ez on that machine, else from its open spaces. A machine that is asleep or needs a login has a dimmed chip whose tooltip says what to do; clicking it opens Settings → Machines.

**Creating.** The button shows a spinner and "Creating…", and the controls stop taking clicks; ✕ and Esc still close. A plain space closes the dialog at once. A branch with the default agent also closes at once: ez makes it in the background and the sidebar shows its progress, as it does for the worktree dialog. A branch with a chosen agent or a first message keeps the dialog open with "Making the branch…" until ez returns, since the space is made after it.

**Error.** The dialog stays open with every choice kept, and a bar in the `blocked` color appears above the footer:

```
│  ⚠ Could not create the branch: 'my feature' is not a valid name.        │
```

The text is ez's or the app's own last error line. Changing anything clears it; Create tries again.

### Look

All colors come from `theme()` and from tree-sidebar's `colors` props (read from `layout()`, as the hover card's button does), so the dialog follows ofirkai and any later change. Today's values:

| Role | Value | From |
|------|-------|------|
| Dialog background | `#15162a` | theme `surface` / `popover` |
| Tile and card fill | `#080c10` | theme `canvas` |
| Border | `#253b52` | theme `border` |
| Hover fill | `#14364e` | theme `hover` |
| Selected fill | `#052970bd` | sidebar `focused_row` |
| Selected border | `#115d97` | sidebar `active_border` |
| Selected title, links | `#57a0ff` | sidebar `agent_title_focused` |
| Primary button, **Start** on hover | fill `focused_row`, border `active_border`, text `agent_title_focused`; hover: fill sidebar `header` at 60 %, border `agent_title_focused` | the hover card's "+ New agent" (`render/space-card.js` `newAgentButton`, commit `9a57d87c`) |
| Project names | `#8387fb`, selected `#b07efb` | sidebar `space_title`, `space_title_active` |
| Text, secondary, faint | `#ffffff`, `#b5b8bb`, `#5c6fae` | theme `foreground`, `muted`, `dim` |
| Error | `#ea417e` | theme `blocked` |
| Branch names | `#58cbe1` | theme `done` |

Text is the UI font at 13 px, titles 14 px semibold, step labels 11 px in `dim`. Corners are 8 px on tiles and cards, 6 px on buttons, as in the sidebar's cards. When the sidebar colors are absent (another layout), the theme's `selected`, `accent` and `solid` stand in.

## Decisions

### D1. A native dialog in resume's shape

```
packages/herdr/herdr-app/mods/new-space/
  mod.json             { "place": "none", "title": "New Space",
                         "overlay": { "kind": "dialog", "width": 760, "height": 600 } }
  main.js              the view: state, drawing, exec, run
  model.js             pure: parsing ez's JSON, merging and ranking projects, tiles, the plan
  test/model.test.js   bun test
  jsconfig.json, gpui-kit.d.ts   written by the app
```

- `main.js` keeps a module cache `{ projects, agents }` so a reopened dialog is full at once, and returns early from every side effect when `checking()`.
- `model.js` has no imports from `herdr`. Its exports: `repoArgs`, `workspaceArgs`, `branchArgs`, `sessionNewArgs`, `parseRepos`, `parseWorkspace`, `parseBranches`, `mergeProjects`, `rank`, `tiles`, `defaultTile`, `validBranch`, `plan`.
- Deployed by one more link in `package.toml`, like every mod:

```toml
# The "New space" dialog (the sidebar's + and each machine's +): what to run, where, a branch; ez lists the projects.
[[files]]
src = "mods/new-space"
dst = "~/.config/herdr-app/mods/new-space"
poke = true
```

- No layout block: the dialog takes no key commands, and it is opened with props.

### D2. How the `+` opens it

- `mods/sidebar-header/main.js` `space-new`: `openOverlay({ mod: "new-space", kind: "dialog", width: 760, height: 600 })`. No machine: the dialog starts on the shown space's machine.
- `mods/tree-sidebar/main.js` `machine-add-<m>`: the same with `props: { machine: m ?? "" }`.
- `mods/tree-sidebar/main.js` `machine-new-<m>` (the "New space there" row of a machine with no spaces): the same as that machine's `+`. On the rail the same row is drawn as a small `+`, which stays a plain `space.new`.
- `mod.open new-space` (the palette, or a key someone binds later) opens it from `mod.json`'s overlay.
- Each button's tooltip changes to "New space…". `cmd-n` keeps `space.new`, and the tooltip of the top `+` names it: "New space… (⌘N makes one at once)".

### D3. ez is the backend

The mod calls ez the way `ez-worktree` does: `exec("env", [..., "ez", "--no-color", ...args], { on })`, then `~/.cargo/bin/ez` when the app's PATH lacks it. `on` is the selected machine, so a remote machine's projects come from its own ez.

| Need | Command | Status in ez |
|------|---------|--------------|
| Project cards, most recently used first, with the branch each is on | `ez repo list --json --sort lru` | exists; gains `last_accessed`, `branch`, `sessions` and `--sort` |
| Projects under the workspace roots that are not registered | `ez workspace list --json` | new |
| Branch chips with their checkouts | `ez repo branches -r <repo> --json` | new |
| Make a branch and its worktree | `ez session new <branch> -r <repo> --json`, with `--background` and `--on-create herdr` for the default tile | exists |
| Register a repo found by Browse… or the workspace list, before its first branch | `ez add <path> --json` | exists; gains `--json` |
| Keep "most recently used" true for plain spaces | `ez repo touch <repo>` | new |

The additions are specified in the ez-workspaces repo: `openspec/changes/launcher-json-queries/`.

- **Rejected: the mod walks folders and reads git itself** (as `navigator` and `ez-worktree` do today). ez already owns the registry, the roots, the sessions and the branch cache, and a second copy of that logic in JavaScript is what `ez-worktree` had to grow.
- **Rejected: one `ez launcher --json` that returns everything.** Three small queries can be answered and drawn one by one, and the branch query depends on the selected project.
- **Older ez.** The mod reads what is there: missing `last_accessed` keeps ez's order, a failing `workspace list` or `repo branches` leaves those parts out, and without `ez add --json` an unregistered repo's branch goes through `ez-worktree`. Nothing in the dialog needs the new ez to make a plain space.

### D4. The tiles and the default

`tiles(onNewSpace, agents, machine)` in `model.js`:

1. **The default agent**, first and preselected:
   - on this computer with `on_new_space` set: a tile named after the line (`ai` → "AI"), tagged "default". It sends no `argv`, so the app runs `on_new_space` as today. When `programs.json` declares the line as an installed agent with a `run` (its key is the line, or its `run` joined is the line: here `"ai": { "run": ["kv", "--ai", "--prompt"] }`, and the app appends the `task` as one more argument), the tile takes a first message: with one, it is started as that `run` with the `task`; without one it still sends no `argv`. That agent is then not listed again as its own tile. (`kv --ai` taking a first message, and its `programs.json` entry, are made outside this change.)
   - otherwise (no `on_new_space`, or a remote machine): the first installed agent from `knownAgents({on})`, tagged "default", started with its `run`.
2. **Terminal**: no `argv`. On this computer with `on_new_space` set, a plain shell is asked for explicitly with the machine's shell as `argv` (`$SHELL`, read once as tree-sidebar's `newAgent` reads it), since a bare `space.new` would run `on_new_space`.
3. **Every other installed agent**, in `knownAgents()`'s order (most picked first), each with its icon.

With no agent installed and no `on_new_space`, Terminal is the default.

### D5. The project list

`mergeProjects({ focusedCwd, spaces, recent, repos, home })` returns the cards, de-duplicated by path, each `{ path, name, branch, repo, tags }`:

1. the focused terminal's folder, tagged "here" (resolved to its repo's root when it is inside a registered repo);
2. ez's repos in `--sort lru` order; one that an open space is in is tagged "open";
3. open spaces and `view.json` `recent` folders that ez does not know.

Only with a search text: `ez workspace list --json` results join, tagged "not opened yet". `rank(projects, text)` filters and orders by name, then path, as the navigator's ranking does. The workspace list is asked for once per open, on the first keystroke.

### D6. Creating: `plan()`

`plan(choice, context)` in `model.js` turns the dialog's state into one of these, and `main.js` runs it. It is the only place that decides, and the tests cover it.

| Choice | Plan |
|--------|------|
| No branch | `run("space.new", { folder, machine, name?, tab?, argv?, task?, focus? })`, close, then `ez repo touch <repo>` without waiting when the folder is a registered repo |
| A branch that a space already shows | `run("space.select", { id })`, close |
| A branch that has a checkout but no space | `run("space.new", { folder: checkout, … })`, close |
| A new branch, default tile, no first message | `ez --on-create herdr session new <branch> -r <repo> --json --background` with `EZ_HERDR_BACKEND=app`, close, and a toast "Creating <branch>"; the job opens the space, as from `ez-worktree` |
| A new branch with a chosen agent, Terminal, or a first message | `ez session new <branch> -r <repo> --json` in the foreground (up to 10 minutes), then `run("space.new", { folder: made.path, … })`, close |
| A branch in a git repo ez does not know | Quietly `ez add <path> --json` first, then as above. If that fails (an older ez without `--json`, a refusal), or ez is missing: close and open `ez-worktree` with `{ folder, machine, branch, tab, argv, task }`, which has the plain git path for repos ez does not know |

`plan` refuses, with a sentence for the error bar: a folder that is not absolute, a branch name that `validBranch` rejects (the rules of `git check-ref-format`), a `task` without an `argv` agent, and a machine that is not connected.

`run()` gives no result, so a failed `space.new` shows as the app's own toast after the dialog has closed, as it does today.

### D7. Remote machines

- Everything is asked of the selected machine: `knownAgents({ on })`, `exec(..., { on })` for ez, and `space.new { machine }`.
- A machine without ez (exit 127 on both paths) gets cards from its open spaces only, a search that filters those and accepts a pasted path, and the branch option through `ez-worktree`.
- Switching machines keeps the tile choice when that agent is installed there, and resets the folder.
- Each machine's last answers are cached for the life of the module, so switching back is instant.

## Rejected: a web page

The first version of this design showed a TypeScript web page in the dialog, served by a local bun server, with the built-in `@web` mod. It was dropped for a native dialog. The experiment that decided it, run on the live app (fork at `d61a364`, macOS) with a throwaway mod and a page that reported back when it loaded and drew:

| Case | Result |
|------|--------|
| `openOverlay({mod: "@web", props: {url}, kind: "dialog"})` | The dialog shows "@web did not load: no mod folder ~/.config/herdr-app/mods/@web" |
| `openOverlay({layout: {type: "block", content: {mod: "@web", props: {url}}}})` as `dialog` or `popup` | The web pane's own bar over an empty body. The page was never requested |
| The same as `kind: "window"` | The page loads, is visible for about 40 ms, then hidden; the web view is made again and again (21 page loads in 15 s) |
| Control: `tab.new {mod: "@web"}` with no overlay open | Loads at once, visible, 60 frames a second |

The app covers every web view while any overlay is open, because a native view draws above everything the app draws (`src/window.rs` `render_web`), so no overlay can show a page without a patch to the fork. A web dialog would also have needed a server process with its own token and lifetime, would not have worked on Linux, and could not call `run`, `pickFolder` or `knownAgents` directly. The native dialog needs none of that.

## Risks / Trade-offs

- **One more click from the `+`.** It used to be instant. Mitigation: `cmd-n` is unchanged, Enter on open creates the same space, and the hover card's "+ New agent" is unchanged.
- **The dialog is useful before ez's additions land, but plainer**: ez's own order instead of most recently used, no "not opened yet" results, and branches through `ez-worktree`. The tasks build that reduced form first.
- **`ez add` from a dialog is a quiet registration.** It happens only when a branch is made in an unregistered repo, where ez would register it on browse anyway. The switch's tooltip says the project will be added to ez.
- **A long foreground `ez session new`** keeps the dialog open. Mitigation: only when an agent or first message is asked; the default path is a background job.
- **The focused terminal's folder as the default** can be an odd place (a temp dir). It is the first card, tagged "here", so it is visible before creating.
- **Two cards a row in a virtual list** means a row is the click-and-keys unit for scrolling; ↑/↓ move by card and the list follows.
- **Remote ez is one round trip per query.** Mitigation: the first frame needs none, and answers are cached per machine.

## Migration Plan

1. Add `mods/new-space` and its `[[files]]` link. The dialog opens with `herdr-app do mod.open --name new-space` only.
2. Point the two `+` controls at it.
3. Land ez's `launcher-json-queries`, install it, and the dialog picks up the richer list by itself.

Rollback: point the two `+` controls back at `space.new`.

## Open Questions

Resolved after review:
- **The "New space there" row** opens the dialog with its machine, like that machine's `+`. The rail's `+` stays a plain `space.new`.
- **Making a branch in a repo ez does not know** registers it quietly with `ez add <path> --json` first; when that fails, the worktree dialog's plain git path makes it.
- **`ai` and the first message.** `kv --ai` is being taught to accept a first message, with a `programs.json` entry that has a `run`; the default tile's box is enabled when that entry is there (D4).

Still open:
- **Should the worktree dialog (`ez-worktree`) move to `ez repo branches --json`** once it exists, and drop its own git reading? Not part of this change.
