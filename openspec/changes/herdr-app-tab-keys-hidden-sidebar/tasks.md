# Tasks

Paths are under `packages/herdr/herdr-app/`. Run tests from `mods/` with `bun test tab-status tree-sidebar`.

## 1. Pills that survive a hidden sidebar

- [x] 1.1 In `mods/tab-status/strip.js`, make `pillPlan` take the running terminals and re-target an outdated or null strip to the focused chat, dropping ended chats. Verify with new cases in `test/strip.test.js`: two jumps in a row, strip null with a last strip, an ended chat, focus on another card, a focused shell; the existing cases still pass
- [x] 1.2 In `mods/tab-status/main.js`, move the pill list out of `render` into a method that both `render` and the key commands can call, passing the running terminals. Verify `herdr-app check mods/tab-status` reports no error and the bar looks the same with the sidebar shown, in both modes

## 2. Tab keys in the tab bar

- [x] 2.1 Add `mods/tab-status/keys.js`: parse `tab-0..9`, `next-tab`, `prev-tab` and map them with the pills to an app command. Verify with `test/keys.test.js`, moving over the tab cases of `tree-sidebar/test/card-strip.test.js` and adding the tenth entry, a missing pill and no pills
- [x] 2.2 Add the `nextCommand()` loop to `mods/tab-status/main.js`, computing the pills on each command and logging unknown commands. Verify `herdr-app do tab-status.tab-2` selects the second entry with the sidebar shown and hidden
- [x] 2.3 In `keys.json`, point the tab keys at `tab-status` and add `alt-0`. Verify `grep -E 'tree-sidebar\.(tab-|next-tab|prev-tab)' keys.json` finds nothing, `cmd-0` is unchanged, and `herdr-app status` shows no keys error
- [x] 2.4 Document the commands and the hidden-sidebar behaviour in `mods/tab-status/README.md`. Verify it lists every command that `keys.js` parses

## 3. Remove the old path

- [ ] 3.1 In `mods/tree-sidebar/main.js`, set `activeKey` in Chats mode to the row of the chat holding the focused terminal. Verify with a list longer than the sidebar that `alt-N` scrolls to an off-screen chat, and that a chat already in view does not move the list
- [x] 3.2 Remove `tab-N`, `next-tab`, `prev-tab` and their `pills` / `strip` inputs from `mods/tree-sidebar/commands.js` and `main.js`, and stop publishing `tab-status.pills`. Verify the tests of both mods pass and `grep -rn "tab-status.pills" mods` finds nothing
- [x] 3.3 Update `mods/tree-sidebar/README.md`: the card strip section and the key table, which still lists `alt-1..9` as `tab.select`. Verify it matches `keys.json`

## 4. Check in the running app

- [x] 4.1 With the sidebar hidden (`ctrl-m`), press `alt-1`, `alt-2`, `alt-0`, `alt-.`, `alt-,` and `cmd-2` in Spaces mode and in Chats mode, once with a zoomed pane. Verify the right entry is selected each time and `herdr-app.log` gets no new `unknown command "tree-sidebar.` or `"tab-status.` line
- [x] 4.2 In Chats mode with the sidebar hidden, jump twice within a card, then to another card, then show the sidebar. Verify the pills match the scenarios in `specs/herdr-tab-keys/spec.md`
