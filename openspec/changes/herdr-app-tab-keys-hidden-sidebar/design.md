# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- herdr-app delivers `<mod>.<command>` to copies on screen only (`send_command`, `src/mods.rs` in the fork). A block in a hidden column does not count, and it is not drawn either.
- `tree-sidebar` builds the Chats cards while drawing, and publishes the focused card as `tree-sidebar.card-strip`. `tab-status` turns that into pills with `pillPlan` (`strip.js`) and publishes them back as `tab-status.pills`, only so that `tree-sidebar` can handle the keys.
- While the sidebar is hidden, the strip stays as it was when last drawn. `pillPlan` rejects a strip published for another terminal than the focused one, so the pills disappear after the first jump.
- The `ofir` layout has one `tab-status` block, in the `work` column, outside the sidebar.

## Goals / Non-Goals

**Goals:**
- One owner for the tab keys: the mod that draws the numbers.
- The keys and the drawn bar come from the same computation.

**Non-Goals:**
- Delivering commands to hidden mods.
- Building Chats cards outside the sidebar. A new chat, or another card, needs the sidebar shown.

## Decisions

### `tab-status` handles the tab commands

It gets a `nextCommand()` loop for `tab-0` to `tab-9`, `next-tab` and `prev-tab`. A pure module, `keys.js`, maps a command and the pills to an app command: `agent.focus` for a chat, `tab.select {id}` for a shell. With no pills it returns `tab.select {index}`, `tab.next` or `tab.prev`. `tab-0` means entry 10, as `agent-0` does in `tree-sidebar`.

Alternatives:
- *Deliver commands to hidden mods in the fork.* This would cover every sidebar key, but changes a documented rule of the app and widens the fork. Commands planned over the sidebar's last drawn tree could also act on outdated rows.
- *Bind the keys to `tab.select:N` again.* Works while hidden, but loses the Chats pills.
- *A new zero-size mod for the keys.* It would need the pills passed through shared state, as today.

### Pills are computed when the key is pressed

The code in `render` that makes the pill list moves to a method that `render` and the command loop both call. Two quick presses then step from the current focus and not from the last drawn frame. `tab-status.pills` has no reader left and is removed.

### `pillPlan` re-targets an outdated strip

When the published strip was made for another terminal, or is null, `pillPlan` looks for the focused terminal among the chats of that strip, or of the last one drawn. If found, those pills stay with that chat selected. Chats whose terminal is no longer running are dropped, so `pillPlan` also takes the running terminals. Panes are not used for this, because a chat can run without one.

A strip published for the focused terminal is used as before, also without ended chats, since a hidden sidebar's strip keeps them. The focused chat always stays: it may run on a second terminal. The existing rule for a focused shell stays, with ended chats dropped there too.

### `tree-sidebar` loses the tab commands

`tab-N`, `next-tab` and `prev-tab` go from `commands.js`, with their `pills` and `strip` inputs, and their tests move to `tab-status`. Keeping both would leave two versions of the same rule. 
### The sidebar follows the focused chat

The old commands also asked the sidebar to scroll to the chat they picked (`reveal`). In Spaces mode the sidebar follows focus by itself, but in Chats mode its `activeKey` is null, so without that request the list would no longer scroll. Chats mode gets an `activeKey` too: the row of the chat holding the focused terminal. The list scrolls by whole cards (its direct children), as the old request did; a card already in view stays put.

This also scrolls the list when focus moves another way, such as a click on a pane. The alternative, a reveal request through shared state, keeps the old behaviour exactly but adds a channel between the mods for something Spaces mode does already.

## Risks / Trade-offs

- [With the sidebar hidden, titles, order and new chats in the strip are as of the last draw] → Status marks come from live agents and ended chats are dropped. Showing the sidebar refreshes the rest.
- [A chat running in two terminals is listed under its first one] → Focusing the second while the sidebar is hidden shows the space's tabs, as today.
- [A chat of another card in the same space counts as a shell of that space] → With the sidebar hidden its tab stays a pill and is reachable; showing the sidebar draws its own card.
- [Another layout without `tab-status` has no tab keys] → `ofir` is the only layout that uses these mods.
- [`alt-0` no longer reaches terminal programs] → Same as `alt-1..9` already.

## Migration Plan

`keys.json` and the mods are linked into `~/.config/herdr-app` and reload live. The mod commands and the bindings must land in one commit. Rollback is reverting that commit.
