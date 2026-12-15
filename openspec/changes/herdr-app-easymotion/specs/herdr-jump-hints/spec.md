# Spec Delta

## Purpose

Lets the person move focus in herdr-app to any visible space, agent, tab or pane with one start key and a short typed label, the way easymotion works in vim.

## ADDED Requirements

### Requirement: One key starts a motion
Pressing `ctrl-;` SHALL start a motion: every target on screen gets a label at the same time and the keyboard goes to the motion until it ends. Pressing `ctrl-;` during a motion SHALL cancel it.

#### Scenario: Start
- **WHEN** the person presses `ctrl-;` with no motion active
- **THEN** labels appear on every target and a MOTION indicator shows the typed keys (none yet)

#### Scenario: Start again cancels
- **WHEN** a motion is active and the person presses `ctrl-;`
- **THEN** the motion ends with no jump and every label disappears

### Requirement: Targets
A motion SHALL label the spaces and agents listed in the sidebar, the tabs of the shown space, the agents the tab bar shows, and the visible (not minimized) panes of the shown tab when it has more than one. An agent shown in both the sidebar and the tab bar SHALL carry the same label in both places.

#### Scenario: Agent shown twice
- **WHEN** agent `claude` appears in the sidebar and in the tab bar
- **THEN** both places show the same label, and typing it focuses that agent once

#### Scenario: Single pane
- **WHEN** the shown tab has only one visible pane
- **THEN** no pane gets a label

#### Scenario: Collapsed space
- **WHEN** a space's agents are folded in the sidebar
- **THEN** the space gets a label and its folded agents do not

### Requirement: Zoomed tab unzooms for the motion
When the shown tab is zoomed, starting a motion SHALL unzoom it so every pane gets a label. Picking another pane SHALL leave the tab unzoomed; picking the pane focused at the start, or any other end of the motion (cancel, or a jump to a space, tab or agent), SHALL zoom it back as it was.

#### Scenario: Zoomed tab, pane picked
- **WHEN** the shown tab has a zoomed pane and the person starts a motion and types another pane's label
- **THEN** every pane is labelled during the motion, and afterwards the tab is unzoomed with the picked pane focused

#### Scenario: Zoomed tab, same pane picked
- **WHEN** the shown tab has a zoomed pane and the person starts a motion and types that pane's own label
- **THEN** the pane is zoomed again, as before the motion

#### Scenario: Zoomed tab, cancelled
- **WHEN** the shown tab has a zoomed pane and the person starts a motion and presses Esc
- **THEN** the same pane is zoomed again

### Requirement: Label assignment
Labels SHALL use leap.nvim's default order `s f n j k l h o d w e i m b u y v r g t a q p c x z`, given out in target priority order. With more than n = 26 targets, every label SHALL be two letters drawn only from the best ⌈√n⌉ letters of the order, for both keys, handed out most comfortable first (`ss sf fs sn ff ns …`), so labels spread over the home row and no label is a prefix of another.

#### Scenario: Few targets
- **WHEN** there are 12 targets
- **THEN** the nearest gets `s`, the next `f`, then `n j k l h o d w e i`

#### Scenario: Many targets
- **WHEN** there are 34 targets
- **THEN** every target gets two letters using only `s f n j k l`: the nearest `ss`, then `sf fs sn ff ns …`, and no label is a prefix of another

#### Scenario: Same screen, same labels
- **WHEN** the person starts a motion twice with nothing on screen and no focus changed in between
- **THEN** every target gets the same label both times

### Requirement: Target priority
Targets SHALL be prioritized by closeness to the focus, nearest first: panes by distance from the focused pane, then sidebar rows by distance from the current row, then tabs by distance from the current tab. The focused pane, row and tab SHALL come last in their group.

#### Scenario: Nearest pane first
- **WHEN** the shown tab has three panes and one is focused
- **THEN** the pane closest to the focused one gets `s`, and the focused pane gets the last pane label

### Requirement: Typed-prefix narrowing
While a motion is active, each typed letter SHALL narrow the motion to labels that start with the typed keys. Matching labels SHALL show the typed part muted and the rest bright. Sidebar rows and tabs whose label no longer matches SHALL dim. Backspace SHALL remove the last typed letter.

#### Scenario: Prefix typed
- **WHEN** labels are two letters and the person types `s`
- **THEN** labels starting with `s` show `s` muted and their second letter bright, and every other labelled row and tab dims

#### Scenario: Backspace
- **WHEN** the person has typed `s` and presses Backspace
- **THEN** every label matches again and nothing is dimmed

### Requirement: Jump
When the typed keys equal a whole label, the motion SHALL end and focus SHALL move to that label's target. Focusing a space selects it, focusing a tab selects it, focusing a pane gives it the keyboard, and focusing an agent shows its space and tab and gives its pane the keyboard. Clicking a label SHALL jump in the same way.

#### Scenario: Jump to an agent in another space
- **WHEN** the person types the label of an agent in a space that is not shown
- **THEN** that space and the agent's tab are shown, the agent's pane has the keyboard, and the labels are gone

#### Scenario: Jump to a pane
- **WHEN** the person types a pane's label
- **THEN** that pane has the keyboard

#### Scenario: Click a label
- **WHEN** the person clicks a pane's label
- **THEN** that pane has the keyboard and the motion ends

### Requirement: Cancel
A motion SHALL end with no jump on Esc, on a typed letter that no label starts with, or on a click outside a label. Ending a motion SHALL remove every label, dim and tint, and give the keyboard back to where it was.

#### Scenario: Esc
- **WHEN** the person presses Esc during a motion
- **THEN** the labels are gone and the previously focused pane still has the keyboard

#### Scenario: Unknown letter
- **WHEN** the person types a letter no label starts with
- **THEN** the motion ends with no jump

### Requirement: Label look
Labels SHALL be drawn as keycaps in one style at two sizes: small, inline on sidebar rows and tabs, and large, centered in each pane, with the pane's name under it, at 70% opacity. While a motion is active, panes SHALL get a 30% dark tint and SHALL NOT be blurred.

#### Scenario: Pane label placement
- **WHEN** a motion starts on a tab split into three panes
- **THEN** each pane shows a large keycap at its center at 70% opacity, its name under it, and the pane's contents stay readable through a 30% tint

### Requirement: Hidden sidebar
When the sidebar is hidden, starting a motion SHALL show it for the motion's duration, and ending the motion SHALL hide it again, whether or not a jump happened.

#### Scenario: Hidden sidebar
- **WHEN** the sidebar is hidden and the person starts a motion, then jumps to a space
- **THEN** the sidebar shows with labels during the motion and is hidden again after the jump
