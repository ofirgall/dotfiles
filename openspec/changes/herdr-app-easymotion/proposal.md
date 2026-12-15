# Proposal

## Why

Moving focus in herdr-app takes a different key family per target: `ctrl-alt-N` for spaces, `ctrl-N` for agents, `alt-N` / `cmd-N` for tabs and `alt-shift-hjkl` for panes. Each needs a count or a direction worked out first. An easymotion-style jump does it in one gesture: press one key, every reachable target gets a short label at once, type the label and focus lands there.

## What Changes

- **A new `easymotion` mod** with one command, `easymotion.start`, bound to `ctrl-;`. Starting labels every target that is on screen:
  - spaces in the sidebar;
  - agents in the sidebar, and the same agents where the tab bar shows them;
  - tabs in the tab bar;
  - panes of the shown tab.
- **Labels** follow leap.nvim: its letter order (`sfnjkl…`), with the targets closest to the focus getting the first letters. Past 26 targets the last letters become two-letter prefixes, so near targets keep single home-row keys.
- **Typing** narrows the labels: the typed part of each label is muted and the rest stays bright. Rows and tabs that no longer match dim. Once a label is complete, focus jumps to its target. A key that matches no label, Esc, or a click outside a label cancels. Clicking a label jumps too.
- **Jumping** runs the matching app command:
  - a space: `space.select`;
  - an agent: `agent.focus` (its space, tab and pane come along);
  - a tab: `tab.select`;
  - a pane: `pane.focus`.
- **The look** follows the approved preview (https://claude.ai/artifact/4KrkcZJnLcxqiCNEw3Ycp8):
  - lavender keycap labels;
  - small labels inline on sidebar rows and tabs;
  - a large label at the center of each pane, with the pane's name under it, at 70% opacity;
  - a 30% dark tint over panes while motion is active, no blur;
  - a small MOTION pill showing the typed keys.
- **`tree-sidebar` and `tab-status`** draw the labels on their own rows from shared state the easymotion mod publishes. No other behaviour of theirs changes.
- **A hidden sidebar** (`ctrl-m`) is shown for the duration of a motion and hidden again afterwards.

## Capabilities

### New Capabilities
- `herdr-jump-hints`: label-based focus jumping in herdr-app. Covers the start key, which targets get labels, label assignment, typed-prefix narrowing, jump and cancel behaviour, and where and how labels are drawn.

### Modified Capabilities
<!-- none: tree-sidebar and tab-status have no spec yet -->

## Impact

- New `packages/herdr/herdr-app/mods/easymotion/` with:
  - `mod.json`;
  - `main.js`: the zero-size tracker plus an overlay over the tab area that captures keys and draws pane labels;
  - `model.js`: pure target collection, label assignment, prefix matching and pane-rect geometry;
  - tests for `model.js`.
- `mods/tree-sidebar`: renders a keycap on space and agent rows while `shared("easymotion")` is active, and dims non-matching rows.
- `mods/tab-status`: the same for tabs and the agents they show.
- `layouts/ofir.json`: a zero-size `easymotion` block, beside `copy-mode`, `history` and `navigator`.
- `keys.json`: `ctrl-;` → `easymotion.start`. Nothing uses `ctrl-;` today: not `keys.json`, the shell, the agents, or KoalaVim and its plugins.
- `package.toml`: a `[[files]]` link for the new mod.
- Optional follow-up outside this repo: herdr-app reporting pane rects in `panes()`, which would replace the computed geometry (see design).
