# Proposal

## Why

Since Dec 20 (`628b9bc2`, `4162ae3c`) the numbered tab keys go to the sidebar's mod, so that they can follow the Chats pills. herdr-app only delivers a mod's commands while that mod is on screen, so hiding the sidebar with `ctrl-m` makes `alt-1..9`, `cmd-1..9` and the next/previous tab keys fail with "unknown command", in Spaces mode as well as Chats mode.

## What Changes

- The tab keys (`alt-1..9`, `cmd-1..9`, `alt-,` / `alt-.`, `ctrl-tab` / `ctrl-shift-tab`, `cmd-shift-[` / `cmd-shift-]`) are handled by the tab bar, which stays on screen when the sidebar is hidden.
- `alt-0` picks the tenth pill or tab. It is unbound today. `cmd-0` stays the size reset.
- In Chats mode with the sidebar hidden, the tab bar keeps its pills when focus moves to another chat of the same card, instead of falling back to the space's tabs.
- In Chats mode the sidebar scrolls to the focused chat whenever focus moves, as Spaces mode does. Until now only some keys did this.
- **BREAKING** (own config only): `tree-sidebar.tab-N`, `tree-sidebar.next-tab` and `tree-sidebar.prev-tab` are replaced by the same names under `tab-status`.

Not included: the other sidebar keys that fail while it is hidden, such as `ctrl-0..9` (agents) and `ctrl-alt-0..9` (spaces).

## Capabilities

### New Capabilities
- `herdr-tab-keys`: which tab or chat the numbered and next/previous tab keys select in herdr-app, in Spaces and Chats mode, with the sidebar shown or hidden.

### Modified Capabilities

None.

## Impact

- `packages/herdr/herdr-app/keys.json`: tab key bindings, plus `alt-0`.
- `packages/herdr/herdr-app/mods/tab-status/`: handles the commands, keeps the pills while the sidebar is hidden.
- `packages/herdr/herdr-app/mods/tree-sidebar/`: loses the tab commands, follows the focused chat; still publishes the card strip.
- READMEs and tests of both mods.
- No change to the herdr-app fork. `alt-0` no longer reaches programs in the terminal.
