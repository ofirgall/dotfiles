# Proposal

## Why

The hover cards of herdr-app's sidebar (agent, space, PR, "+N more") get in the way once you act. Clicking a space leaves its card open over the terminal, a clicked agent's or PR's card comes back after a tiny mouse move, and typing never closes a card.

## What Changes

- A press on an agent row, a space or a PR closes the open card. So does choosing an agent, space or tab inside a card.
- Any key press closes the open card, shortcuts included, whichever terminal or field has the keyboard. A modifier pressed alone does not count.
- A key press, or a press on the tab, closes the tab bar's tab preview too.
- A dismissed card stays closed until the pointer leaves its row and comes back.
- Controls that act on the card itself (copy, "Last turn") keep it open.
- Fix: after a press inside one card, resting on another row could open the first row's card.
- herdr-app (our fork) gets a one-shot "next key press" call for mods. Typing must not get slower: with no mod waiting, a key costs one empty check.

## Capabilities

### New Capabilities
- `herdr-hover-dismiss`: when the hover cards of herdr-app's sidebar and pull-requests panel are dismissed, how long they stay dismissed, and the limit on what this may cost while typing.

### Modified Capabilities
<!-- none: the hover cards have no main spec yet (pr-hover-card is still in progress, and this does not contradict it) -->

## Impact

- `packages/herdr/herdr-app/mods/tree-sidebar/`: `hover.js`, `main.js`, possibly `render/`, tests, README.
- `packages/herdr/herdr-app/mods/pull-requests/`: the byte-identical `hover.js` copy, and `main.js`.
- `packages/herdr/herdr-app/mods/tab-status/`: `main.js` and its README.
- `~/workspace/personal/herdr-app` (the fork, a separate repo): `src/window.rs`, `src/mods.rs`, `defaults/herdr.d.ts`, `defaults/AGENTS.md`, tests. Needs a rebuild and an app restart.
- `packages/herdr/herdr-app/package.toml`: `min_rev` moves to the fork commit with the new call.
- The click half works on the current app. The typing half is inert until the app is rebuilt.
