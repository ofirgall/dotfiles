# Spec Delta

## Purpose

Forking Claude chats in herdr-app: starting a fork from the menu, a key or an agent skill, recording which chat each fork came from, and showing that lineage on the agent hover card with links that focus or resume the other chat.

## ADDED Requirements

### Requirement: Fork from the agent menu
The right-click menu of a Claude agent (its sidebar row or its pane) SHALL offer "Fork chat" and "Fork chat → split". "Fork chat" SHALL open the fork in a new tab of the parent's space. "Fork chat → split" SHALL open it in a split beside the parent's pane. A terminal that runs no Claude session SHALL NOT get these items.

#### Scenario: Fork to a new tab
- **WHEN** the person right-clicks a Claude agent row and picks "Fork chat"
- **THEN** a new tab opens in that agent's space, running a fork of the agent's session, and is focused

#### Scenario: Fork to a split
- **WHEN** the person right-clicks a Claude agent's pane and picks "Fork chat → split"
- **THEN** a split opens beside that pane, running a fork of the session, and is focused

#### Scenario: Not a Claude terminal
- **WHEN** the person right-clicks a shell pane with no Claude session
- **THEN** the menu has no fork items

### Requirement: Fork keys
`ctrl-b f` SHALL fork the focused Claude agent into a new tab of its space. `ctrl-b shift-f` SHALL fork it into a split beside its pane. When the focused terminal runs no Claude session, the keys SHALL do nothing except show a notice saying there is nothing to fork.

#### Scenario: Key fork
- **WHEN** a Claude agent is focused and the person presses `ctrl-b f`
- **THEN** a fork of its session opens in a new tab of its space

#### Scenario: Nothing to fork
- **WHEN** a plain shell is focused and the person presses `ctrl-b f`
- **THEN** no tab opens and a notice says there is no chat to fork

### Requirement: A fork is a new session from the parent's history
A fork SHALL resume the parent's session as a new session with its own id, so the parent's session is left unchanged. It SHALL start in the parent's folder and run the way the parent runs: under KoalaVim sidekick when the parent's session started as one, bare otherwise.

#### Scenario: Parent keeps its session
- **WHEN** an agent is forked and the person sends a message in the fork
- **THEN** the parent's chat does not receive that message, and the parent's session id is unchanged

#### Scenario: Sidekick parent
- **WHEN** a parent session started under KoalaVim sidekick is forked
- **THEN** the fork also runs under KoalaVim sidekick

### Requirement: Fork lineage is recorded
When a fork's session starts, its session id and its parent's session id SHALL be recorded persistently, so the lineage survives restarts of the app, the core and either chat. The fork's terminal SHALL also carry its parent's session id as a label while it runs.

#### Scenario: Lineage survives restart
- **WHEN** a fork is made, then herdr-app and both chats are closed and the app is started again
- **THEN** resuming the fork shows on its hover card the chat it was forked from

#### Scenario: Only forks are recorded
- **WHEN** a Claude session is started or resumed without forking
- **THEN** no lineage entry is recorded for it

### Requirement: Hover card shows the parent
The hover card of a Claude agent whose session is a fork SHALL show a "⑂ forked from ‹parent›" line naming the parent by its chat title, or by a short session id when it has no title. It SHALL mark whether the parent is running.

#### Scenario: Fork card
- **WHEN** the pointer rests on a fork's agent row
- **THEN** its hover card shows "⑂ forked from" followed by the parent chat's title

### Requirement: Hover card lists forks
The hover card of a Claude agent whose session has forks SHALL show "⑂ N forks", with one row per fork naming it by title (or short id) and marking whether it is running, newest first.

#### Scenario: Parent card
- **WHEN** a session has been forked twice and the pointer rests on its agent row
- **THEN** its hover card shows "⑂ 2 forks" with both forks listed

### Requirement: Lineage links focus or resume
Clicking the parent line or a fork row on a hover card SHALL focus that chat's terminal when one runs it. Otherwise it SHALL resume the session the way it ran (sidekick or bare) in that session's folder (home when the folder is gone) and focus it: as a new tab in an existing local space already working in that folder, else in a new space.

#### Scenario: Linked chat is running
- **WHEN** the person clicks "⑂ forked from ‹parent›" and the parent runs in a terminal
- **THEN** that terminal is focused and no new space opens

#### Scenario: Linked chat is not running
- **WHEN** the person clicks a fork row whose session no terminal runs, and no space has a terminal in the fork's folder
- **THEN** a new space opens in the fork's folder, resumes the fork, and is focused

#### Scenario: Linked chat is not running, its folder has a space
- **WHEN** the person clicks a fork row whose session no terminal runs, and a local space (dotfiles, say) has a terminal in the fork's folder
- **THEN** the fork resumes as a new tab in that space, focused, and no new space opens

### Requirement: fork-msg skill
herdr-app SHALL ship a `fork-msg` agent skill. When a Claude agent in herdr-app runs `/fork-msg <message>`, its own chat SHALL be forked into a new tab of its space, with `<message>` as the fork's first message. The calling agent SHALL report the fork's terminal and continue its own work.

#### Scenario: Agent forks itself with a message
- **WHEN** the person runs `/fork-msg try the token-bucket variant` in an agent
- **THEN** a new tab opens in that agent's space, running a fork of its chat that starts working on "try the token-bucket variant", and the lineage is recorded

#### Scenario: Outside herdr-app
- **WHEN** `/fork-msg` runs in a terminal that is not a herdr-app terminal
- **THEN** no fork is made and the agent says forking needs herdr-app

### Requirement: A fork does not fork again from copied history
A chat forked by `fork-msg` SHALL treat the `/fork-msg` request copied from its parent's history as already done, and SHALL work on its first message instead of forking again.

#### Scenario: Fork starts on its message
- **WHEN** a fork made by `/fork-msg do X` starts
- **THEN** it works on "do X" and makes no further fork
