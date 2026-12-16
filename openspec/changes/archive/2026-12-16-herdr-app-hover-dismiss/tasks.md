# Tasks

Paths are under `packages/herdr/herdr-app/` unless they start with `fork:`, which is `~/workspace/personal/herdr-app`.

## 1. Hover controller

- [x] 1.1 `mods/tree-sidebar/hover.js`: `close()` clears the pointer state and remembers the rows under the pointer (they nest) as dismissed; `over()` ignores each until its "left". Verify with new cases in `test/hover.test.js`: a repeated "entered" after `close()` stays closed, leaving and returning opens, another row opens its own card after a press inside the first, and `close()` before opening keeps it closed
- [x] 1.2 Copy it to `mods/pull-requests/hover.js`; verify `pr-card-sync.test.js` passes

## 2. Clicks

- [ ] 2.1 `mods/tree-sidebar/main.js`: add `closeCards()` (both controllers) and call it from both space `down` handlers, `pressAgent`, `agentMenu` and the space menu. Verify in the app: left and right press on a space and an agent close the card, and it stays closed on a nudge
- [ ] 2.2 Close on choosing inside a card: `prPeek.focusAgent` and `focusSpace`, fork links, the space card's agents and tabs, and the linked agents and spaces in `mods/pull-requests/main.js`. Verify each closes the card in the app
- [ ] 2.3 Check that copy rows and "Last turn" keep the card open, adding `stop_propagation` on mouse down where the press reaches the row below. Verify in the app for the agent, space and PR cards
- [x] 2.4 Describe dismissal in `mods/tree-sidebar/README.md` and run `bun test` in both mods; verify it passes

- [x] 2.5 Give the scroll lists of both mods an `id`, so a press that closes a card still clicks. Verify in a headless run of the real mod: with a card open, clicking an agent focuses it

## 3. `nextKeyPress()` in the fork

- [x] 3.1 fork: `src/mods.rs`: the waiter list and the cancellable async `nextKeyPress`; `src/window.rs`: one `intercept_keystrokes` handler that returns at once with no waiters, ignores lone modifiers and never stops propagation. Verify it builds
- [x] 3.2 fork: tests: a plain key and a bound shortcut each resolve a waiter and still reach their target, a lone modifier doesn't, ten keys resolve it once, closing the mod copy drops its waiter, and keys with no waiter cause no mod render. Verify the fork's tests pass
- [x] 3.3 fork: document it in `defaults/herdr.d.ts` and `defaults/AGENTS.md`; verify any test that checks the typings passes

## 4. Keys

- [x] 4.1 tree-sidebar and pull-requests: on entering a row, wait on `herdr.nextKeyPress?.()` (at most one outstanding), then close, redrawing only if a card was open. Verify the mods still load and hover on the app without the call
- [x] 4.4 `mods/tab-status/main.js`: a key or a press on the tab closes the tab preview and it stays closed until the tab is left. Verify in a headless run of the real mod
- [ ] 4.2 Build and run the fork, then compare typing before and after with `HERDR_APP_BENCH`: with no card, script renders and window frames per second match the old build; with a card open, one extra sidebar render per dismissal and no visible delay on the first character. Record the numbers in design.md; if the first character lags, delay the close as the design says and measure again
- [x] 4.3 Commit the fork change and set `min_rev` in `package.toml`; verify `dots lint` passes

## 5. Integration

- [ ] 5.1 Walk through every scenario in `specs/herdr-hover-dismiss/spec.md` in the running app, including typing in a terminal with the pointer parked on a row, and "+N more" with an inner agent card open
