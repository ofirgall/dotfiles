# Spec Delta

## ADDED Requirements

### Requirement: Forked agents are marked in the sidebar

The tree sidebar SHALL draw a fork glyph on the row of every agent whose chat is a fork, after the
agent's name. Agents that are not forks SHALL NOT get the glyph.

#### Scenario: A fork's row

- **WHEN** a terminal runs a chat that was forked from another chat
- **THEN** its agent row in the sidebar shows the fork glyph after the agent's name

#### Scenario: A chat that is not a fork

- **WHEN** a terminal runs a chat that was not forked
- **THEN** its agent row shows no fork glyph

### Requirement: Forked agents are marked in the tab bar

The tab bar SHALL draw the fork glyph on a tab whose agent (the agent whose program icon the tab
shows) is a fork, after that icon.

#### Scenario: A fork's tab

- **WHEN** a tab's agent is a forked chat
- **THEN** the tab shows the fork glyph after its program icon

#### Scenario: A tab whose agent is not a fork

- **WHEN** a tab has no agent, or its agent is not a fork
- **THEN** the tab shows no fork glyph

### Requirement: The fork mark survives a resume and leaves after a clear

A chat SHALL be marked as a fork whenever it runs, including after it is resumed in a new
terminal. A terminal whose chat changes to a session that is not a fork SHALL lose the mark.

#### Scenario: A fork resumed from its hover-card link

- **WHEN** a fork that is not running is resumed (from a lineage link, or after a KoalaVim restart)
- **THEN** its new terminal's row and tab show the fork glyph

#### Scenario: A clear in a fork

- **WHEN** the user runs `/clear` in a forked chat, which starts a new session
- **THEN** that terminal's row and tab no longer show the fork glyph

### Requirement: The fork glyph is configurable

Both the sidebar and the tab bar SHALL take a `fork_glyph` prop that sets the glyph. An empty string
SHALL turn the mark off.

#### Scenario: The mark turned off

- **WHEN** `fork_glyph` is `""` in a mod's props
- **THEN** that mod draws no fork mark

### Requirement: A lineage link opens the linked chat's hover card

Hovering a link in a hover card's fork lineage (the parent or one of the forks) SHALL open a second
hover card for that chat beside the first one. Both cards SHALL stay open while the pointer is on
either card or on the link. Clicking the link SHALL still focus or resume the chat.

#### Scenario: Hovering a running fork

- **WHEN** the pointer rests on a lineage link whose chat runs in a terminal
- **THEN** a second card opens with that chat's agent hover card: title, last prompt, last reply,
  recap, status and time, model and context, branch and folder

#### Scenario: Hovering a chat that is not running

- **WHEN** the pointer rests on a lineage link whose chat runs in no terminal
- **THEN** a second card opens with the chat's title, last prompt, last reply and recap from its
  transcript, and says it is not running

#### Scenario: Moving into the second card

- **WHEN** the pointer moves from the link into the second card
- **THEN** both cards stay open

#### Scenario: Leaving both cards

- **WHEN** the pointer leaves the link, the second card and the first card
- **THEN** both cards close, as a single hover card closes now

#### Scenario: The second card's own links

- **WHEN** the second card has its own fork lineage
- **THEN** its links are shown and clickable, and hovering them opens no third card
