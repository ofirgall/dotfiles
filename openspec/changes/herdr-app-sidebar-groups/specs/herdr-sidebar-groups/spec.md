# Spec Delta

## Purpose

Lets the herdr-app tree-sidebar organize a machine's spaces into named groups that can be collapsed, minimized, jumped to and rearranged, so related work stays together and unrelated work stays out of the way.

## ADDED Requirements

### Requirement: Groups belong to one machine section
A group SHALL belong to exactly one machine and SHALL be drawn inside that machine's section, between the machine header and the machine's spaces. Groups SHALL be drawn in their stored order. Spaces with no group SHALL be drawn under an implicit "Ungrouped" section after that machine's groups. The Ungrouped section SHALL be shown only when the machine has at least one group.

#### Scenario: Grouped and ungrouped spaces
- **WHEN** this computer has groups "work" and "personal", and space "scratch" has no group
- **THEN** the sidebar shows "work" with its spaces, then "personal" with its spaces, then "Ungrouped" with "scratch", all under the "This computer" header

#### Scenario: No groups defined
- **WHEN** a machine has no groups
- **THEN** its spaces are drawn as they are today, with no group headers and no Ungrouped header

### Requirement: Group header
A group header SHALL show the group's name, a `+` control and a chevron, in the style of the machine header. Clicking `+` SHALL create a new space on that machine in that group. Clicking the header or the chevron SHALL toggle collapse.

#### Scenario: New space from a group header
- **WHEN** the user clicks `+` on the "work" header
- **THEN** a new space is created on that machine and it appears inside "work"

### Requirement: A space is in exactly one group
Each space SHALL be in at most one group, and a space in no group SHALL be in Ungrouped. A space that tree-sidebar has not been told about SHALL be in Ungrouped, unless it was created from a group's `+`.

#### Scenario: Assigning a grouped space to another group
- **WHEN** space "api" is in "work" and the user moves it to "personal"
- **THEN** "api" shows only in "personal"

### Requirement: Worktree spaces follow their root
A worktree space nested under another space SHALL be in the same group as the root space of its nesting. Moving any space of a nesting to another group SHALL move the root and every space nested under it. A worktree space that tree-sidebar creates SHALL get its parent's group.

#### Scenario: Dragging a worktree moves its family
- **WHEN** "wt: feat-x" is nested under "api" in "work", and the user drags "wt: feat-x" onto the "personal" header
- **THEN** "api" and "wt: feat-x" both move to "personal", and they keep their nesting

#### Scenario: New worktree space inherits the group
- **WHEN** an agent in "api" (group "work") enters a new worktree and tree-sidebar makes a space for it
- **THEN** the new space is in "work"

### Requirement: Collapse a group
Toggling collapse SHALL hide a group's spaces and agents and keep its header. A collapsed header SHALL show the counts of its agents by status. Collapse state SHALL be kept per window and survive a reload of that window. Other windows SHALL be unaffected.

#### Scenario: Collapsed header shows counts
- **WHEN** "personal" has 3 idle agents and 1 blocked agent, and the user collapses it
- **THEN** its body hides, and its header shows the idle and blocked counts

### Requirement: Minimize a group
Minimizing a group SHALL fade it out and then fold it into a "+N more groups" row at the end of its machine section. N SHALL be the number of minimized groups there. Hovering the row SHALL list the hidden groups, and each group in that list SHALL be restorable. Minimize state SHALL be shared through the space-meta doc. A minimized group, its spaces and their agents SHALL get no jump numbers.

#### Scenario: Minimize and restore
- **WHEN** the user minimizes "personal"
- **THEN** it fades out and a "+1 more groups" row appears at the end of the machine section, and restoring it from the row's hover list draws it back in its place

#### Scenario: Shared across windows
- **WHEN** "personal" is minimized in one window
- **THEN** every other window shows it minimized too

### Requirement: Jump numbers with groups
Jump numbers SHALL follow the drawn order. An open group's header SHALL take no number, and its spaces SHALL be numbered as before. A collapsed group SHALL take one jump number in the space numbering. Its spaces and their agents SHALL take none. Spaces in Ungrouped SHALL be numbered as before.

#### Scenario: Collapsed group takes one slot
- **WHEN** "work" is open with spaces "api" and "web", and "personal" (3 spaces) is collapsed after it
- **THEN** "api" is 1, "web" is 2, "personal" is 3, and the next space shown after "personal" is 4

### Requirement: Peek a collapsed group by its number
Jumping to a collapsed group's number SHALL open the group for a peek and focus its first space. While peeked, its spaces and agents SHALL be numbered as in an open group. The group SHALL collapse again as soon as the focused space is outside the group, even if a space inside it was focused during the peek. Only the chevron, the header click or the toggle command SHALL open a group for good.

#### Scenario: Peek then leave
- **WHEN** the user presses the jump key of collapsed "personal", then focuses one of its spaces, then focuses a space in "work"
- **THEN** "personal" opens on the jump and stays open while its space is focused, then collapses when focus moves to "work"

### Requirement: Move a space to a group
The user SHALL be able to move a space to a group by dropping it on the group's header, by the space menu's "Move to group ›", or by the `move-space-to-group` command. "Move to group ›" SHALL list the machine's groups, "Ungrouped" and "New group…". "New group…" SHALL ask for a name, create the group and move the space into it. A space SHALL move only to a group of its own machine.

#### Scenario: Drop a space on a group header
- **WHEN** the user drags space "scratch" onto the "work" header
- **THEN** the header lights up as a drop target, and on drop "scratch" becomes the last space of "work"

#### Scenario: Other machine's group refused
- **WHEN** the user drags a space of this computer over a group header in the "vps" section
- **THEN** the header shows no drop target and a drop does nothing

### Requirement: Move an agent to a group
Dropping an agent row on a group header SHALL move that agent's whole tab into the group. The tab SHALL go to the group's space for the agent's folder, as that space's last tab. If the group has no such space, a new space for that folder SHALL be created in the group first. Dropping an agent on a space card in any group SHALL keep working as today.

#### Scenario: Group already has a space for the folder
- **WHEN** an agent working in `~/code/api` is dropped on "work", which has a space for `~/code/api`
- **THEN** the agent's tab moves into that space as its last tab

#### Scenario: No space for the folder
- **WHEN** an agent working in `~/code/new` is dropped on "work", which has no space for that folder
- **THEN** a new space for `~/code/new` is created in "work", and the tab moves into it

### Requirement: Define, rename and delete groups
A group header's context menu SHALL offer New group, Rename, Delete, and Minimize or Restore. The `new-group` command SHALL also create a group. A group name SHALL be non-empty. Deleting a group SHALL remove it and SHALL move its spaces to Ungrouped. Deleting a group SHALL NOT close any space or agent.

#### Scenario: Delete a group
- **WHEN** the user deletes "personal", which holds 2 spaces
- **THEN** the "personal" header disappears, and its 2 spaces show under Ungrouped with their agents intact

#### Scenario: Rename
- **WHEN** the user renames "work" to "atlas"
- **THEN** the header shows "atlas" in every window, and its spaces stay in it

### Requirement: Group commands
tree-sidebar SHALL accept the mod commands `new-group`, `move-space-to-group`, `toggle-group-collapse` and `toggle-group-minimize`. They SHALL act on the focused space's group, or on the focused space where a space is meant.

#### Scenario: Toggle collapse by command
- **WHEN** a space in "work" is focused and `tree-sidebar.toggle-group-collapse` runs
- **THEN** "work" collapses

### Requirement: Space order keeps groups together
Herdr's own space order SHALL list each machine's spaces group by group, in group order, then Ungrouped. Within a group, spaces SHALL keep their worktree nesting and their relative order. Moving a space between groups SHALL reorder it in herdr's space order to match.

#### Scenario: Core order follows groups
- **WHEN** space "scratch" moves from Ungrouped to the end of "work"
- **THEN** herdr's space order puts "scratch" right after the last space of "work"

### Requirement: Groups on the narrow rail
On the narrow sidebar (rail), each group header SHALL show as a rail cell with the group's initial and a tooltip with its name. Clicking the cell SHALL toggle collapse. Collapsed groups SHALL hide their space cells.

#### Scenario: Rail cell
- **WHEN** the sidebar is narrow and "work" is collapsed
- **THEN** a "W" cell shows with tooltip "work", and no cells for its spaces
