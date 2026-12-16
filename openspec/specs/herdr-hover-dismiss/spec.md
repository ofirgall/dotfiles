# herdr-hover-dismiss Specification

## Purpose
Defines when the hover cards of herdr-app's sidebar and pull-requests panel get out of the way after a click or a key press, how long they stay away, and that this never slows typing.

## Requirements

### Requirement: A press on a row closes its card
A left or right press on an agent row, a space or a PR SHALL close the open hover card at once, and SHALL cancel a card that is about to open.

#### Scenario: Click a space
- **WHEN** a space's card is open and the user clicks that space
- **THEN** the space is selected and the card closes on the press

#### Scenario: Click an agent
- **WHEN** an agent's card is open and the user clicks its row, in a space's card or in the agents list
- **THEN** the agent is focused and the card closes on the press

#### Scenario: The click still acts
- **WHEN** a press on a row closes its card and the button is released on that row
- **THEN** the row's own action runs, as it does with no card open

#### Scenario: Click a PR
- **WHEN** a PR's card is open and the user clicks its `#N` token or its row in the pull-requests panel
- **THEN** the PR opens in the browser and the card closes on the press

#### Scenario: Click before the card opens
- **WHEN** the user clicks a row before its card has opened and leaves the pointer there
- **THEN** no card opens

### Requirement: Navigating from inside a card closes it
Choosing an agent, space, tab or forked chat inside a hover card SHALL close the card.

#### Scenario: Agent listed in a PR card
- **WHEN** the user clicks an agent in a PR's card
- **THEN** that agent is focused and the card closes

### Requirement: Controls of the card keep it open
Copying a value and expanding or folding a section inside a hover card SHALL leave the card open.

#### Scenario: Copy a branch
- **WHEN** the user clicks the branch in an agent's card
- **THEN** the branch is copied and the card stays open

#### Scenario: Expand the last turn
- **WHEN** the user clicks "Last turn" in an agent's card
- **THEN** the section expands and the card stays open

### Requirement: Any key press closes the card
A key press in the app window SHALL close the open hover card and cancel one about to open, whichever terminal or field has the keyboard. This includes shortcuts. The key SHALL still do what it does without a card.

#### Scenario: Type in a terminal
- **WHEN** a card is open and the user types `a` in the focused terminal
- **THEN** the card closes and the terminal receives `a`

#### Scenario: Press a shortcut
- **WHEN** a card is open and the user presses a key bound to an app command
- **THEN** the card closes and the command runs

#### Scenario: Modifier alone
- **WHEN** a card is open and the user presses and releases only Cmd, Ctrl, Alt or Shift
- **THEN** the card stays open

### Requirement: A key or a press on the tab closes the tab preview
A key press, or a left, middle or right press on a tab, SHALL close the tab bar's preview of a tab and cancel one about to open. The preview SHALL stay closed until the pointer leaves that tab and returns. A modifier pressed alone SHALL NOT close it.

#### Scenario: Click a tab with its preview open
- **WHEN** a tab's preview is open and the user clicks that tab
- **THEN** the preview closes on the press and the tab is selected

#### Scenario: Type with a preview open
- **WHEN** a tab's preview is open and the user types in a terminal
- **THEN** the preview closes, the terminal receives the key, and moving the mouse within the tab does not reopen it

### Requirement: A dismissed card stays closed until the pointer leaves
After a press or key closes a card while the pointer is on its row, that card SHALL stay closed until the pointer leaves the row and returns. Other rows' cards SHALL open as usual.

#### Scenario: Nudge the mouse while typing
- **WHEN** a key closed a row's card and the pointer moves a little but stays on the row
- **THEN** the card does not open

#### Scenario: Leave and return
- **WHEN** the pointer leaves the row and rests on it again
- **THEN** its card opens after the usual delay

#### Scenario: Move to another row
- **WHEN** a card was closed by a press inside it and the pointer then rests on another row
- **THEN** the other row's card opens, not the closed one

### Requirement: Dismissal does not slow typing
Closing cards on key presses SHALL NOT delay, reorder or drop input. A key SHALL reach its target without waiting for a mod. While no card is open or pending, key presses SHALL cause no mod work or redraw on behalf of this feature.

#### Scenario: Typing with no card
- **WHEN** the user types with no card open or pending
- **THEN** no mod runs or redraws because of the key presses

#### Scenario: Burst of keys with a card open
- **WHEN** a card is open and the user types ten keys quickly
- **THEN** all ten reach the terminal in order, and the card is closed once
