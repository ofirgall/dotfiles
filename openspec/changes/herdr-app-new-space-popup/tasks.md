# Tasks

Paths are relative to `packages/herdr/herdr-app/` unless stated. Run the tests with `bun test` in `mods/new-space/`. Never test in the person's own window: after each UI step, copy the mods into an isolated sandbox instance (its own `HERDR_APP_HOME`, `XDG_STATE_HOME` and `HC_SESSION`), run `herdr-app check` on the copy, then open the dialog there and take a screenshot with `herdr-app shot` before calling the step done.

Sections 1 to 5 need only today's ez. Section 6 needs the ez change `launcher-json-queries` (in `~/workspace/personal/koala-monorepo/ez-workspaces/openspec/changes/`) built and installed.

## 1. Model (pure)

- [x] 1.1 `mods/new-space/model.js`: `repoArgs`, `parseRepos` for `ez repo list --json` (today's fields, and `last_accessed`, `branch`, `sessions` when present). Verify with `test/model.test.js` against a captured `ez repo list --json` and against one with the new fields.
- [x] 1.2 `mergeProjects` and `rank` (design D5): the focused folder first and tagged "here", ez's repos in their order, open and recent spaces ez does not know, no duplicate paths, "open" tags, and search by name then path. Verify with tests: a focused folder inside a registered repo becomes that repo's card; a temp folder stays its own card.
- [x] 1.3 `tiles` and `defaultTile` (design D4). Verify with tests: `on_new_space` set locally gives the "default" tile with no `argv`; unset, or a remote machine, gives the first installed agent; no agents gives Terminal; Terminal carries the shell as `argv` only when `on_new_space` is set locally.
- [x] 1.4 `validBranch` and `plan` (design D6) for the no-branch rows and the refusals. Verify with tests: each row of the table gives its plan; a relative folder, a bad branch name, a `task` without an agent and an unconnected machine are refused with a sentence.

## 2. The dialog, plain spaces

- [x] 2.1 `mods/new-space/mod.json` and `main.js`: the 760 × 600 frame, header with ✕, the two step labels, footer with the Create button; colors from `theme()` and tree-sidebar's `colors`; nothing runs when `checking()`. Verify with `herdr-app check`, then `herdr-app do mod.open --name new-space` and a screenshot against the wireframe.
- [ ] 2.2 Tiles: `knownAgents({on})` with the last known list first, icons, selection, a second row when they wrap, the failed-check line. Verify by screenshot, and by renaming an agent off the PATH.
- [ ] 2.3 Cards: the module cache, `ez repo list --json` through `exec` (PATH, then `~/.cargo/bin/ez`), `mergeProjects`, the two-column virtual list with its scrollbar, selection, the "here" and "open" tags, the always-drawn **Start**. Verify by screenshot with the real 26 repos, and that the list still shows spaces when `ez` is renamed away.
- [x] 2.4 Search field: filter and rank on change, first result selected, a typed path that exists as "Use this folder" (`test -d` through `exec`), the "Nothing found" card. Verify each by typing in the app.
- [ ] 2.5 **Browse…** with `pickFolder`, and the empty state's "Choose a folder…" card. Verify that the chosen folder becomes the first, selected card.
- [x] 2.6 Create, **Start** and double-click run `plan` and `space.new`, then close. Verify in the app: open and Create gives the same space as `cmd-n` (folder and `ai` running); Terminal gives a plain shell; an agent tile starts that agent; **Start** on another card uses that folder.
- [x] 2.7 The first-message box (shown for agents that take one, disabled with a tooltip otherwise; enabled for the default `on_new_space` tile when `programs.json` declares that line as an installed agent with a `run`, design D4) and More options (name, first tab's name, background). Verify each by creating a space and checking its name, its tab's name, the agent's first message, and that a background one does not take the screen.
- [ ] 2.8 Keys and hover help: focus in the search field on open, Enter, Esc, ↑/↓ and ctrl-p/ctrl-n, Tab / shift-tab over tiles, `cmd-o`; a `.tooltip()` on every control. Verify that every flow in the spec can be done with the mouse only, then with keys only.

## 3. Branches with today's ez

- [x] 3.1 The switch, drawn only for a git repo (`is_git` from ez, else `git rev-parse` through `exec`); the branch field with a prefilled name; the button's label; `validBranch` marking. Verify by screenshot on a repo and on a non-repo folder.
- [x] 3.2 `plan` for a new branch: the background job for the default tile (`--on-create herdr`, `EZ_HERDR_BACKEND=app`), the foreground `ez session new … --json` then `space.new` for an agent or first message, and for a repo ez does not know a quiet `ez add <path> --json` first, with the hand-off to `ez-worktree` (plain git) when that fails. `ez-worktree` passes a `task` prop on. Verify with tests for the plans, then in the app: a branch with the default tile opens its space under its repo in the sidebar; one with Codex and a first message starts Codex there with that message.
- [ ] 3.3 Creating and error states: spinner, controls inert, the error bar with ez's last error line. Verify with a branch name ez refuses, and by making ez fail (`EZ_CONFIG_DIR` pointing nowhere).

## 4. Machines

- [ ] 4.1 Machine chips (only with a remote machine), the `+` chip opening `machine-add`, dimmed chips for machines that are away, `props.machine` preselection. Verify by screenshot with one remote machine connected, and with none.
- [ ] 4.2 The remote state: tiles from `knownAgents({on})` with the first installed agent as default, cards from that machine's ez or its open spaces, no Browse…, the "Where on <machine>?" label, per-machine cache. Verify by making a space on a real machine, with ez and without it there.

## 5. Wiring

- [ ] 5.1 `package.toml`: the `[[files]]` link for `mods/new-space` with its comment. Verify with `dots lint`, `dots plan` and `dots apply`.
- [ ] 5.2 `mods/sidebar-header/main.js` `space-new` opens the dialog; tooltip "New space… (⌘N makes one at once)". Verify by clicking it; `cmd-n` still makes a space at once.
- [ ] 5.3 `mods/tree-sidebar/main.js` `machine-add-<m>` and the "New space there" row (`machine-new-<m>`, expanded sidebar) open the dialog with `props: { machine: m ?? "" }`. Verify on this computer's header and on a remote machine's: the dialog opens on that machine. The rail's `+` (and the rail form of the row) is unchanged.
- [ ] 5.4 Footer links: "Resume a past chat…" (`mod.open resume`), "Open an existing worktree…" (`ez-worktree`, `action: "open"`, disabled off a repo). Verify each closes the dialog and opens the other one.
- [x] 5.5 Update `SETTINGS.md`'s "New spaces start `ai`" section: the two `+` controls open the dialog, whose default tile is `on_new_space`. Verify that the section matches what they do.

## 6. With ez's `launcher-json-queries`

- [ ] 6.1 `ez repo list --json --sort lru`: most recently used order and each card's current branch from `branch`. After a plain `space.new` in a registered repo, run `ez repo touch` without waiting. Verify: make a space in an old project, reopen the dialog, and it is first after "here".
- [x] 6.2 `workspaceArgs`, `parseWorkspace`: on the first keystroke, ask `ez workspace list --json` once and add unregistered projects to search results, tagged "not opened yet". Verify with a test for the merge, and in the app with a folder under a workspace root that ez has not registered.
- [x] 6.3 `branchArgs`, `parseBranches`: branch chips from `ez repo branches -r <repo> --json`, with "open" and "has a folder" marks; `plan` goes to an existing checkout or its space. Verify with tests for both plans, and in the app with a branch that already has a worktree.
- [x] 6.4 `ez add <path> --json` before the first branch in an unregistered repo, falling back to `ez-worktree` when it fails (built in 3.2; with today's ez the add fails and the fallback runs). Verify in the app with a fresh clone.
- [ ] 6.5 An older ez still works: each new query failing leaves only its part out. Verify by running the dialog against the ez release before the change.

## 7. Integration check

- [ ] 7.1 A full pass in the real app:
  - the top `+` then Create gives the same space as `cmd-n`;
  - **Start** on a card; a search; a pasted path; Browse…;
  - an installed agent with a first message;
  - a new branch with the default tile, and with an agent; a branch that already has a checkout;
  - a remote machine from its header `+`;
  - an error and a second try;
  - `bun test` green, `herdr-app check` passing, no errors in `herdr-app status`.

## Workflow follow-up

- Archive the change with `/opsx:archive` after it is in use.
