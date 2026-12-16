# Tasks

All paths are relative to `packages/herdr/herdr-app/mods/tree-sidebar/` unless stated. Run the tests with `bun test` in that folder. After each UI step, reload the linked mod (`touch -h` the mod link) and take a screenshot to check it.

## 1. Group data model (pure)

- [x] 1.1 Add `groups.js` with `groupsOf`, `groupOf` (resolved through the root space), `withGroup`, `withNewGroup`, `withRenamedGroup`, `withoutGroup`, `withGroupMinimized` over the `ofir.space-meta` value (design D1, D2). Verify with `test/groups.test.js`:
  - a nested space reads its root's group;
  - an unknown group id reads as Ungrouped;
  - delete clears the members;
  - a name must be non-empty.
- [x] 1.2 Add `orderByGroups` to `groups.js`: a stable sort of top-level families by machine, then group index, then Ungrouped last, keeping worktrees after their root (D3). Verify with tests: a family stays together, and the order within a group is unchanged.

## 2. Ordering and tree shape

- [x] 2.1 In `main.js` `setMeta`, read `groups`, and publish `setShared("tree-sidebar.groups", ...)`. Verify that `shared("tree-sidebar.groups")` lists the groups after a doc write (`hc` doc set, then check it in the app). (live check pending)
- [x] 2.2 Use `orderByGroups` in `ordered()` after `nestSpaces`, so `space.move` keeps groups together. Verify: put a space in a group through the doc, and herdr's space order (`hc space ls`) puts it with its group. (live check pending)
- [x] 2.3 Add `withGroupHeaders(tree, groups, { collapsed, peeked })`. It inserts `group:` nodes with status counts, drops the spaces of collapsed groups, and adds an Ungrouped header only when the machine has groups (D4). Verify with tests in `test/groups.test.js`. A machine with no groups must give the input tree unchanged.

## 3. Drawing, collapse and the rail

- [x] 3.1 Draw group header nodes in `grouped()` for both renderers: rows and cards. Use the machine header's style (name, `+`, chevron), and show status counts when collapsed. Verify by screenshot with two groups and Ungrouped, and with no groups (no visual change). (live check pending)
- [x] 3.2 Collapse toggle through the header or chevron, kept in `localStorage["groups.collapsed"]` (D7). Verify: collapse, reload the window, and it stays collapsed. A second window is not affected. (live check pending)
- [x] 3.3 Rail cells for group headers: the initial, a tooltip with the name, and click toggles collapse. Verify by screenshot on the narrow sidebar. (live check pending)
- [x] 3.4 The group `+` runs `space.new {machine}` and assigns the next new space on that machine within 5 s to the group (D9). Verify: click `+` on a group, and the new space appears inside it. (live check pending)
- [x] 3.5 Document groups (headers, collapse, Ungrouped, `+`) in `README.md`, and verify the section matches the behavior seen above.

## 4. Numbering and peek

- [x] 4.1 `numbering.js`: a collapsed (not peeked) group node takes a jump number, and open group headers and Ungrouped headers take none. `spaceForJump` returns `{kind:"group", id}` for a group slot (D5). Verify with `test/numbering.test.js` against the spec's scenario "Collapsed group takes one slot".
- [x] 4.2 `commands.js` `planCommand` turns a group jump into `{ peekGroup }`. `main.js` sets `this.peeked`, focuses the group's first space, and clears the peek on render when the focused space is outside the group (D6). Verify with `test/commands.test.js`, then by hand: jump in, focus another group, and it collapses again. (live check pending)
- [x] 4.3 Clicking the chevron or header while peeked makes the group open for good. Verify by hand. (live check pending)

## 5. Minimize groups

- [x] 5.1 A group-level fold in `cards-model.js`: minimized groups, with their spaces, go into a `more:groups:<machine>` row at the end of the section, with no numbers. Verify with `test/cards-model.test.js`.
- [x] 5.2 `toggleGroupMinimized` in `main.js`: fade out, local update, `doc.update` with `withGroupMinimized`, and roll back on failure (the same as `toggleMinimized`). Verify by hand that the group fades out and the row shows "+1 more groups", and that a second window shows it minimized. (live check pending)
- [x] 5.3 The "+N more groups" hover card lists the hidden groups, each with Restore. Verify by hand that a restore draws the group back in its place. (live check pending)

## 6. Moving spaces and agents

- [x] 6.1 A group header is a drop target for a dragged space on the same machine. The drop applies `withGroup` to the whole family (D8). Verify by hand:
  - dragging a worktree moves its root too;
  - a header in another machine's section shows no drop mark. (live check pending)
- [x] 6.2 A group header is a drop target for an agent row:
  - it finds the group's space for the agent's folder and moves the tab there as the last tab;
  - otherwise it creates the space with `space.new {folder}`, assigns it, then moves the tab.
  Verify both cases by hand. (live check pending)
- [x] 6.3 worktree-spaces: a worktree space created under a grouped space inherits the group through its parent. `groupOf` already resolves through the root, so make sure no stray `group` key is written. Verify in `test/worktree-spaces.test.js`.

## 7. Menus, naming and commands

- [x] 7.1 Add a group naming dialog overlay (text field, OK/Cancel, empty names refused) that sends `tree-sidebar.group-named:<json>`. Verify: New group creates a named group, and Rename renames it in every window. (live check pending)
- [x] 7.2 `term-menu/main.js`:
  - a `group` menu kind (New group, Rename, Delete, Minimize/Restore), opened by right-clicking a group header;
  - the space menu gets "Move to group ›", which opens a popup listing the groups from `shared("tree-sidebar.groups")` for that machine, plus Ungrouped and New group….
  Verify each item by hand. Delete sends the spaces to Ungrouped and closes nothing. (live check pending)
- [x] 7.3 `commands.js`: `new-group`, `move-space-to-group`, `toggle-group-collapse`, `toggle-group-minimize` (D11). Verify with `test/commands.test.js`, then run each one through `keys.json` bindings. (unit-tested; keys.json bindings pending, left to the user)
- [x] 7.4 Document the menus, commands, peek numbering, minimize and drag and drop in `README.md`. Verify that the documented commands exist in `commands.js`.

## 8. Integration check

- [ ] 8.1 A full pass:
  - two machines (this computer and a remote), each with groups;
  - collapse, peek, minimize and restore;
  - drag spaces and agents;
  - `bun test` green;
  - a screenshot of the final sidebar.
  Verify that herdr's space order matches the drawn order (`hc space ls`).

## Workflow follow-up

- Bump herdr-app `min_rev` if a core change turns out to be needed (none planned).
- Archive the change with `/opsx:archive` after it is in use.
