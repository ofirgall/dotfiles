# Design

## Context

tree-sidebar (`packages/herdr/herdr-app/mods/tree-sidebar/`) already has most of the parts groups need:

- **Machine sections.** `main.js` `grouped()` draws a header per machine: icon, name, `+` (`space.new {machine}`) and a chevron. The fold is kept in `this.folded`, which is saved to `localStorage["machines.folded"]`.
- **Minimize.** A space's `minimized` flag lives in the `ofir.space-meta` doc (`spaces[id].minimized`).
  - `toggleMinimized` fades the space out (`MINIMIZE_FADE_MS`), changes the local set, then writes the doc. It rolls back if the write fails.
  - `cards-model.js` `foldMinimized` turns the hidden spaces into a `more:` row, whose hover card lists them.
- **Nesting.** `spaces[id].parent` (`withNesting`, `dropNesting`) together with git decide the worktree tree (`nestSpaces`).
  - `ordered()` sends `space.move` until herdr's space order matches the drawn tree.
- **Drag and drop.** `this.pressed`, `hoverSpace`, `dropSpace` and `dropMark` handle spaces dropped on spaces. Agents dropped on spaces go through the tab move (`tab.move {space}`, on this computer only).
- **Numbers.** `numbering.js`: `jumpNumbers(tree, skip)` / `spaceForJump` / `agentLabels` number the flat tree and leave out `numberSkip`, which is skip plus what minimize hides.
- **Menus.** term-menu draws the space menu and reads `shared("tree-sidebar.minimized")` to label Minimize or Restore. Its items run `tree-sidebar.<cmd>:<arg>`, which `main.js` handles at about line 1115.

The requirements are in `specs/herdr-sidebar-groups/spec.md`.

## Goals / Non-Goals

**Goals:**
- Groups are one more layer in the existing tree. Drawing, numbering, minimize and drag reuse the space-level code paths rather than forking them.
- Every pure decision (assignment, order, numbering, folding) lives in testable modules (`groups.js`, `numbering.js`, `cards-model.js`). `main.js` only wires them up.

**Non-Goals:**
- Groups that span machines. Nesting groups inside groups.
- Moving tabs between machines (already out of scope for agent drops).
- Group colors or icons beyond the initial on the rail.
- Changing how machine sections fold.

## Decisions

### D1. Data model in `ofir.space-meta`

```jsonc
{
  "v": 1,
  "groups": [ { "id": "g-k3x9", "name": "work", "machine": null, "minimized": true } ],  // array order = drawn order
  "spaces": { "<space id>": { "group": "g-k3x9", "parent": "...", "minimized": true, "skip": true } }
}
```

- **The order is the array order.** A separate `order` field would just be another thing to keep consistent.
- **`machine` is `null` for this computer.** A group shows only in its machine's section.
- **Group ids** are random and short, made on the client. Names are not unique and are not keys, so renaming is a one-field write.
- **Only a root space stores `group`.** A worktree space's group comes from its root at read time. This way a family can't split, and a re-parent needs no fixups.
  - If a nested space does carry a `group` (from an older write or a race), it is ignored while the space is nested.
- **Unknown group ids** (the group was deleted in another window) read as Ungrouped.
- **Rejected: storing the members on the group** (`groups[].spaces`). It makes "exactly one group" something every writer must keep true. With the space pointing at its group, one-group-per-space holds by construction.

### D2. New pure module `groups.js`

It holds `groupsOf(meta, machine)`, `groupOf(meta, tree, spaceId)` (resolved through the root), `withGroup(meta, spaceIds, groupId|null)`, `withNewGroup`, `withRenamedGroup`, `withoutGroup` (also clears `spaces[*].group` for that id), `withGroupMinimized`, and `orderByGroups(rows, meta)`. They follow `worktree-spaces.js`'s `with*` style: input meta in, new meta out. Each is used both for the optimistic local update and inside `doc.update`.

### D3. Ordering: group first, inside `ordered()`

Today: `nestSpaces(list)` → target order → `space.move`. New: `nestSpaces` runs first. Then the top-level families are sorted stably by `(machine, group index, Ungrouped last)`, and each family keeps its worktrees right after its root. The target order comes from that.

Because the sort is stable, the relative order within a group is herdr's current order. Reordering spaces by drag inside a group keeps working, and `move-space-up` / `move-space-down` stay within the group's bounds.

**Rejected: a drawing-only grouping that leaves herdr's order alone.** Number keys come from the drawn order while herdr and other clients see the core order. The two would disagree, and `space.move` drags would land in odd places.

### D4. Tree shape: group header nodes in the flat tree

`buildTree` stays as it is. A new step, `withGroupHeaders(tree, groups, state)`, puts `{ id: "group:<gid>", group: { id, name, collapsed, peeked, counts } }` nodes into the flat list in front of each group's spaces. It drops the spaces of collapsed (and not peeked) groups, and adds an Ungrouped header when the machine has groups.

The renderers (`drawNodes`, `drawCards`, `compact`) learn one more node kind, much as `foldMinimized` already added the `more` kind. Group minimize folds group nodes and their spaces into a `more:groups:<machine>` row, through a group-level twin of `foldMinimized` in `cards-model.js`.

### D5. Numbering

`jumpNumbers` already walks the flat tree. It learns two rules:
- A `group:` node of a collapsed, not peeked group takes a number.
- Group nodes of open groups, and Ungrouped headers, take none.

The hidden spaces are already gone from the tree, so they get no numbers. Minimized groups are folded before numbering, so they take none either.

`spaceForJump` returns `{ kind: "group", id }` for a group slot. `planCommand` then turns that into `{ peekGroup: id }`.

### D6. Peek is a single transient state

`this.peeked` holds at most one `group id`, in memory only.
- A jump to a collapsed group sets it and focuses the group's first space.
- On every render, if the focused space's group is not `this.peeked`, the peek is cleared. Focus moving anywhere else, by mouse, keys or another mod, collapses the group again, with no event to wire.
- Clicking the chevron or the header while peeked clears the peek and removes the group from `collapsed`, so it stays open for good.

**Rejected: focusing nothing on a peek** (just showing the spaces). The spec says the group recollapses once focus is "outside". Focusing the first space gives that check a defined starting point, and the user lands somewhere useful.

### D7. Collapse storage

The ids go in `localStorage["groups.collapsed"]`, the same mechanism as `machines.folded`. Collapse is a per-window viewing choice. Minimize is a shared "out of the way" choice, so it goes in the doc. Stale ids from deleted groups are harmless and are pruned on write.

### D8. Drag and drop onto a group header

The header is a drop target for both drag kinds:
- **A space.** `hoverGroup` marks the header when the dragged space is on the same machine (`(machine ?? null)` equal). On drop: `withGroup(meta, family(spaceId), gid)`, applied locally and then written to the doc. `ordered()` then moves it to the end of the group.
- **An agent.** On drop:
  1. Find the agent's folder. Use its program's folder (`claude.cwd`, else the pane's cwd), which is the same source worktree-spaces uses.
  2. Look for a space in the group whose `place()` folder is that folder.
  3. If one is found: `tab.move { space }`. A tab appends at the end by default; if not, follow with a reorder to the last index.
  4. Otherwise: `space.new { name, folder, focus: false }`. Record a pending assignment `{ folder, machine, group, until }`. When the space appears, assign the group and then move the tab. This is the same "wait for the new space" pattern `worktree-spaces.js` uses for worktree spaces.

Agents only drop on this computer, as today.

### D9. New space from `+` gets the group

`space.new` does not return the new id to the mod. Clicking a group's `+` records `this.pendingGroup = { machine, group, at }`. The next space never seen before on that machine, within 5 s, is assigned to that group, and the record is cleared. Spaces created any other way get no group, so they show in Ungrouped.

### D10. Menus and naming

- **term-menu** gets a `group` menu kind: New group, Rename, Delete, Minimize or Restore. The space menu gets "Move to group ›". term-menu has no submenus, so this opens a second popup listing the groups, Ungrouped and New group….
- **The group list** reaches term-menu through `setShared("tree-sidebar.groups", [{id,name,machine,minimized}])`, alongside `tree-sidebar.minimized`.
- **Naming** (New group, Rename) uses a small dialog overlay with a text field, in the style of ez-worktree's name dialog. It runs `tree-sidebar.group-named:<json>` back to the mod.

### D11. Commands

`commands.js` `SIMPLE` gains `new-group`, `move-space-to-group`, `toggle-group-collapse` and `toggle-group-minimize`.
- `move-space-to-group` opens the "Move to group ›" popup for the focused space.
- The toggles act on the focused space's group, and do nothing in Ungrouped.

## Risks / Trade-offs

- **[`space.move` churn]** Regrouping several spaces at once sends a burst of moves, and each one syncs through the core. → `ordered()` already simulates the batch and waits before retrying (`orderingDue`). Group moves go through the same path.
- **[Two windows regroup at once]** → Every change is a `doc.update` compare-and-set built from `with*` functions. A conflict replays the update on the newer value, and the last writer wins per space.
- **[Number shifts while peeking]** A peek opens a group, so the numbers after it shift until it closes. → The user accepted this with shared numbering. The peek ends as soon as focus leaves.
- **[Pending assignment catches the wrong space]** Another client could create a space on the same machine within the 5 s window. → Match on the machine and on the folder when known (agent drop). For `+`, accept the small race: the space just lands in a group and can be moved.
- **[Ungrouped header noise]** → The Ungrouped header is shown only when the machine has at least one group, so the sidebar of a user with no groups is unchanged.

## Migration Plan

Nothing to migrate. An existing doc has no `groups`, so every space is Ungrouped and no headers are drawn: the sidebar looks exactly as it does today. To roll back, revert the mod. The extra `groups` / `spaces[*].group` keys are ignored by the old code.

## Open Questions

- Should the "+N more groups" hover card also list the agents of each hidden group, as the space `more:` card does? This only affects the card's contents, and can be decided while building it.
