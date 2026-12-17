# Proposal

## Why

The "new space" `+` controls in herdr-app run a bare `space.new`: a space in whatever folder the focused terminal happens to be in, running `on_new_space` (`ai`). Everything else a new space can be is spread over places a newcomer has to know about: the navigator for folders, the worktree dialog for branches, the tab bar's `+` menu for other agents, `ctrl-b r` for old chats, Settings for machines. None of it is reachable from the `+`, and most of it is keyboard-first.

The `+` should open one friendly screen that offers all of it with the mouse, with defaults good enough that a single click still makes a useful space.

## What Changes

- **A "New space" dialog**, a native gpui-kit mod (`mods/new-space/`) built the way `mods/resume` is: `mod.json` with `"place": "none"` and a dialog overlay, a `main.js` view, a pure `model.js`, and `test/*.test.js`.
  - Pick what runs (tiles: the default agent, a terminal, any installed agent), where (project cards, one search field, the system folder picker), and optionally a new branch, a first message, a name, and the machine.
  - Defaults are filled in: opening the dialog and clicking **Create space** gives what the `+` gives today. Each project card has a one-click **Start** button.
  - Mouse first: every action is a click target of at least 32 px, nothing needs a key, and every control explains itself on hover. Enter creates and Esc closes as a bonus.
  - Links to what is not a "new" space: **Resume a past chat…** (`mods/resume`), **Open an existing worktree…** (`mods/ez-worktree`), **Add a machine…** (`machine-add`).
- **ez is the data backend**, as `fr --json` is for resume. The dialog reads projects from `ez repo list --json`, unregistered projects from `ez workspace list --json`, and branches from `ez repo branches --json`, and makes branch spaces with `ez session new <branch> -r <repo> --json`. The new ez queries are specified in the ez-workspaces repo, in its change `launcher-json-queries`.
- **The sidebar's `+` controls open the dialog**: the `+` in the sidebar's top row (`mods/sidebar-header`), and the `+` on each machine header and the "New space there" row of a machine with no spaces (`mods/tree-sidebar`), which preselect their machine. `cmd-n`, `ctrl-b ctrl-n` and the collapsed rail's `+` stay instant `space.new`. The tab bar's `+` is unchanged.
- **Without ez** (not installed, or an older ez, or a remote machine without it), the dialog still works with open and recently closed spaces as its projects, and the branch option goes through the existing `ez-worktree` dialog's plain git path.

## Capabilities

### New Capabilities
- `herdr-new-space-popup`: the "New space" dialog of herdr-app: what it offers, its defaults, which controls open it, its mouse and keyboard behavior, remote machines, and what it does without ez.

### Modified Capabilities
<!-- none: sidebar-header and tree-sidebar have no spec yet -->

## Impact

- **New:** `packages/herdr/herdr-app/mods/new-space/` (`mod.json`, `main.js`, `model.js`, `test/model.test.js`).
- `packages/herdr/herdr-app/package.toml`: a `[[files]]` link for `mods/new-space`.
- `packages/herdr/herdr-app/mods/sidebar-header/main.js` (`space-new`) and `mods/tree-sidebar/main.js` (`machine-add-<m>`, `machine-new-<m>`): open the dialog in place of `space.new`.
- `packages/herdr/herdr-app/mods/ez-worktree/main.js`: passes a `task` prop on to `space.new`, for the hand-off.
- **ez-workspaces** (`~/workspace/personal/koala-monorepo/ez-workspaces`): the change `openspec/changes/launcher-json-queries/` there. The dialog works reduced until it is installed.
- No change to the herdr-app fork, `keys.json`, or the layout.

## Where the model code lives

The pure model code of this change (the parsing, planning and bookkeeping that used to sit in this mod's `model.js` and sibling files) now lives in `@herdr/agent-model`, the `shared/agent-model/` package of herdr-app. The mods carry a vendored copy in their `agent-model/` folder (`bun scripts/agent-model.ts vendor <mod-dir>` in herdr-app). Model edits are made in herdr-app and re-vendored, never in the vendored copy; what stays in the mod is its view code, click handling and glue. See the herdr-app change `shared-agent-model`.
