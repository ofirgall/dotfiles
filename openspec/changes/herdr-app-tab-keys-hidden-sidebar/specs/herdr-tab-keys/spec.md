# Spec Delta

## Purpose

Defines which tab or chat herdr-app's numbered and next/previous tab keys select, so that they always match the tab bar on screen, with the sidebar shown or hidden.

## ADDED Requirements

### Requirement: Tab keys work with the sidebar hidden
The numbered tab keys and the next/previous tab keys SHALL work the same whether the sidebar is shown, collapsed or hidden, in Spaces mode and in Chats mode.

#### Scenario: Numbered key in Spaces mode
- **WHEN** the sidebar is hidden, Spaces mode is on and the user presses `alt-2`
- **THEN** the space's second tab is selected and no error toast appears

#### Scenario: Numbered key in Chats mode
- **WHEN** the sidebar is hidden, the tab bar shows chat pills and the user presses `alt-2`
- **THEN** the chat or shell of the second pill gets focus

#### Scenario: Next tab
- **WHEN** the sidebar is hidden and the user presses `alt-.`
- **THEN** the next tab or pill is selected

#### Scenario: Zoomed pane
- **WHEN** a pane is zoomed, the sidebar is hidden and the user presses `alt-1`
- **THEN** the first tab or pill is selected

### Requirement: Numbers follow the tab bar
A numbered tab key SHALL select the entry at that position in the tab bar: the Nth pill when the bar shows pills, otherwise the space's Nth tab. `alt-1..9` and `cmd-1..9` SHALL select entries 1 to 9.

#### Scenario: Pill of a shell
- **WHEN** the third pill is a shell of the selected chat and the user presses `alt-3`
- **THEN** that shell's tab is selected

#### Scenario: Chats mode with no pills
- **WHEN** Chats mode is on, the bar shows the space's tabs and the user presses `alt-2`
- **THEN** the space's second tab is selected

#### Scenario: No such pill
- **WHEN** the bar shows three pills and the user presses `alt-7`
- **THEN** focus does not change

### Requirement: Alt-0 selects the tenth entry
`alt-0` SHALL select the tenth pill, or the space's tenth tab when the bar shows no pills. `cmd-0` SHALL keep resetting the app's sizes.

#### Scenario: Ten tabs
- **WHEN** the bar shows ten or more entries and the user presses `alt-0`
- **THEN** the tenth entry is selected

#### Scenario: Size reset
- **WHEN** the user presses `cmd-0`
- **THEN** the sizes are reset and the selected tab does not change

### Requirement: Next and previous wrap around the bar
The next and previous tab keys SHALL step through the entries the tab bar shows, in order, wrapping at both ends. With no pills they SHALL step the space's tabs.

#### Scenario: Past the last pill
- **WHEN** the last pill is selected and the user presses `alt-.`
- **THEN** the first pill is selected

#### Scenario: Keys pressed quickly
- **WHEN** the first of four pills is selected and the user presses `alt-.` twice quickly
- **THEN** the third pill ends up selected

### Requirement: Pills stay while the sidebar is hidden
In Chats mode with the sidebar hidden or collapsed, the tab bar SHALL keep the card's pills when focus moves to another chat of that card or to one of its shells, and SHALL mark the focused one as selected. Chats that have ended SHALL be dropped.

#### Scenario: Two jumps in a row
- **WHEN** the sidebar is hidden, the bar shows chats A, B and C, and the user presses `alt-2` then `alt-3`
- **THEN** B and then C gets focus, and the bar still shows A, B and C with C selected

#### Scenario: A chat ends
- **WHEN** the sidebar is hidden and chat A ends while B has focus
- **THEN** A's pill goes away and the remaining pills are renumbered

#### Scenario: Focus leaves the card
- **WHEN** the sidebar is hidden and focus moves to a chat of another card, in another space
- **THEN** the bar shows that space's tabs and the tab keys select those tabs

#### Scenario: Sidebar shown again
- **WHEN** the sidebar is shown again after focus moved to another card
- **THEN** the bar shows the pills of the focused chat's card

### Requirement: The sidebar shows the focused chat
In Chats mode with the sidebar shown, the sidebar SHALL bring the card holding the focused chat into view when focus moves to that chat. A card already in view SHALL NOT move the list.

#### Scenario: Chat below the visible rows
- **WHEN** the chat of the second pill is scrolled out of view in the sidebar and the user presses `alt-2`
- **THEN** the chat gets focus and its card scrolls into view

#### Scenario: Chat already visible
- **WHEN** the chat's card is fully in view and the user presses its number
- **THEN** the chat gets focus and the list does not scroll
