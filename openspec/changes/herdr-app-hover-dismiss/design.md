# Design

## Context

See proposal.md for motivation. What shapes the approach:

- One `makeHover` controller (`hover.js`) holds the open state. tree-sidebar has two (`hover`, and `innerHover` for cards inside the "+N more" card), the pull-requests panel has one. The two `hover.js` files must be byte-identical (`pr-card-sync.test.js`).
- `close()` resets the open card and its timers, but not which row or card the pointer is on. A simulation reproduced both results: a repeated "entered" event reopens the closed card, and a stale `over.card` makes the next row open the old one.
- GPUI ends an element's hover during a press and after a key press, and reports it again on the next mouse move. The fork's `should_dispatch_hover` (`crates/herdr-shell/src/materialize.rs`) drops an exit while the pointer is still inside the element. So mods see a second "entered" without a "left", and a key press never closes a card. A real exit does get through.
- Mods see key events only while they hold the keyboard.

## Goals / Non-Goals

**Goals:**
- One dismissal path, `close()`, for presses and keys.
- No work per key unless a mod is waiting for one.

**Non-Goals:**
- Keys typed into a web pane's page: they may go to the system web view without reaching GPUI.
- Plain tooltips, menus and dialogs.
- Changing `should_dispatch_hover`.

## Decisions

### 1. The controller remembers the dismissed rows

The controller keeps the set of rows the pointer is on. `close()` marks all of them dismissed and clears `over` and the side popup's `on`. In `over()`, an "entered" for a dismissed row is ignored, and a "left" clears it.

It is a set because rows nest: a PR's `#N` token lies inside its space's or agent's row, and a nudge re-enters both. Remembering only one row let the other's "entered" reopen a card.

This works because the fork drops the false exits, so any "left" a mod receives is real.

*Alternative:* a cooldown after `close()`. Rejected: a pointer parked on the row while typing would reopen the card when it ran out.

### 2. Presses close in the handlers that already exist

The space `down` handlers (list and cards style), the row menus, and the agent, space and fork choices inside cards call one `closeCards()` in `main.js`, which closes both controllers. Copy and fold controls don't call it. Their presses must not bubble to the row under the card, so any that lack `stop_propagation` on mouse down get it.

### 3. `nextKeyPress()`: a one-shot call in the fork

`nextKeyPress(): Promise<null>` resolves on the next key press in the app.

- `mods::init` registers one `cx.intercept_keystrokes` handler for the app, so extra windows don't add more. Interceptors run before key bindings, so shortcuts count too. `capture_key_down` on the root is not enough: a binding can consume the key first.
- The handler returns at once when the waiter list is empty. Otherwise it takes the whole list and wakes the waiters. It never stops propagation, calls a mod or awaits.
- The promise settles as a task of the mod runtime, outside key dispatch, so the key doesn't wait for it.
- GPUI also reports a modifier tapped alone as a keystroke (`shift`, `control`, `alt`, `platform`, `function`). The handler ignores those.
- It passes no key to the mod. Dismissal doesn't need it, and the call can't become a key logger by accident.
- It is cancellable, so closing a mod copy drops its waiter.

```
key ─► interceptor ─► bindings / terminal        (never waits)
          │
          └─ waiters? ── none ─► return
                 └────── some ─► wake ─► (later) mod: close(), one redraw
```

*Alternatives:*
- Let the dropped hover exit through on a key press. One line, but mods can't tell it from a real exit, so the next nudge reopens the card.
- Publish a key counter through `setShared`. Rejected: it redraws every mod on every key.
- A callback per key. Rejected: it runs script on every key.

### 4. Mods wait only while it matters

A mod asks for the next key when the pointer enters a row, with at most one wait outstanding per mod. Asking on entry, not on open, lets a key also cancel a card about to open. When it resolves, the mod calls `closeCards()` and redraws only if a card was open. Repeated keys find no waiter, because a dismissed row doesn't ask again.

Mods call it as `herdr.nextKeyPress?.()`, like `setWebCovered`, so they still load on an app without it.

### 5. The scroll lists get an id

An unnamed scroll list is identified by its position in draw order. Closing a card changes that position, so every row below it got new element state, and GPUI forgot the press: the card closed and the click did nothing. A fixed `id` on the list of each mod keeps the rows' state. Spaces were not affected, as they act on the release, not on a click.

### 6. The tab preview waits for a key the same way

tab-status has its own open state, so it gets the same rule in its own few lines: one wait, armed on entering a tab, and the tab stays dismissed until left.

## Risks / Trade-offs

- [The sidebar's redraw when the card closes shares the main thread with the terminal's echo] → At most one per dismissed card, the same redraw as closing by moving away. Measure it (task 4.2). If it shows, delay the close by a frame or two so the echo is drawn first.
- [A real "left" might be lost when a row moves under a still pointer, leaving it dismissed] → It costs one missed hover: the next time the pointer passes over the row, leaving it clears the dismissal.
- [tree-sidebar has uncommitted work from other changes] → Keep the edits small, and don't commit unrelated hunks.
- [Interceptors are app-wide, so keys in a second window also close cards] → Accepted: you are typing, so the card is in the way.

## Migration Plan

1. Ship the mod changes; mods reload live and the click half works at once.
2. Commit the fork change, set `min_rev`, then rebuild and restart the app to turn on the typing half.

Rollback: revert either half on its own. The optional call keeps old and new combinations working.
