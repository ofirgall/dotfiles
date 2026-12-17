# Proposal

## Why

herdr-app's tree-sidebar lists every space of a machine in one flat list. The only ways to tidy it are to minimize single spaces into "+N more" or to fold a whole machine. With many spaces open across several projects, there is no way to keep related spaces together, hide a whole project at once, or save jump numbers for the work in front of you. Named groups do all three. Their header works like the machine header the sidebar already has.

## What Changes

- **Groups inside each machine section.** The tree becomes Machine › Group › Space › Worktree › Agent.
  - A group has a header in the machine header's style: name, `+` (new space in this group), and a chevron.
  - Spaces that have no group show under an implicit **Ungrouped** section.
- **Each space is in exactly one group.**
  - Worktree spaces always follow their root space's group. Moving any member of a family moves the root and all its worktrees.
  - A worktree space that tree-sidebar creates gets its parent's group.
- **Collapse.** The chevron hides a group's body, and the header then shows its agents' status counts. Collapse is saved per window.
- **Minimize.**
  - A minimized group fades out and goes into a "+N more groups" row at the end of its machine section. Hovering that row lists the hidden groups. Minimize is shared across windows.
  - A minimized group and everything in it give up their numbers.
- **Numbering.** An open group's header has no number, and its spaces are numbered as before.
  - A collapsed group takes one slot in the space jump numbering. Its spaces and agents give up their numbers.
  - Jumping to that number opens the group for a peek. It collapses again once focus leaves the group.
- **Moving things between groups.**
  - Drag a space onto a group header.
  - Drag an agent onto a group header. The agent's tab moves to that group's space for the agent's folder, as its last tab. If the group has no such space, one is created there.
  - Use the space menu's **Move to group ›** (the list of groups, plus **New group…**).
  - Use mod commands.
- **Defining groups.**
  - A group header's context menu offers New group, Rename, Delete, and Minimize/Restore.
  - Deleting a group sends its spaces to Ungrouped.
  - Mod commands: `new-group`, `move-space-to-group`, `toggle-group-collapse`, `toggle-group-minimize`.
- **Narrow sidebar (rail).** A group header shows as a rail cell with the group's initial.
- **Space order.** The core's space order keeps each group's spaces together, in group order, so number keys and `space.move` stay consistent.

## Capabilities

### New Capabilities
- `herdr-sidebar-groups`: named groups of spaces in herdr-app's tree-sidebar: how they are defined and stored, how spaces and agents move between them, collapse, minimize, jump numbering, ordering, and the narrow rail.

### Modified Capabilities
<!-- none: the tree-sidebar mod has no spec yet -->

## Impact

- `packages/herdr/herdr-app/mods/tree-sidebar/`:
  - `main.js`: `grouped()`, `ordered()`, the drag and drop code, the meta doc reads and writes, and minimize.
  - `cards-model.js`: folding minimized groups.
  - `numbering.js`: jump numbers for collapsed groups.
  - `commands.js`: the new commands.
  - `worktree-spaces.js`: a new worktree space inherits its parent's group.
  - `README.md` and tests.
- `packages/herdr/herdr-app/mods/term-menu/main.js`: the group header menu, and the space menu's "Move to group ›".
- **The `ofir.space-meta` doc.** It gains `groups` (id, name, order, minimized, machine) and `spaces[id].group`. Readers that ignore unknown keys are unaffected.
- **Keybindings.** `keys.json` can bind the new `tree-sidebar.*` commands.

## Where the model code lives

The pure model code of this change (the parsing, planning and bookkeeping that used to sit in this mod's `model.js` and sibling files) now lives in `@herdr/agent-model`, the `shared/agent-model/` package of herdr-app. The mods carry a vendored copy in their `agent-model/` folder (`bun scripts/agent-model.ts vendor <mod-dir>` in herdr-app). Model edits are made in herdr-app and re-vendored, never in the vendored copy; what stays in the mod is its view code, click handling and glue. See the herdr-app change `shared-agent-model`.
