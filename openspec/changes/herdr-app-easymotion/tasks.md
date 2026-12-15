# Tasks

## 1. Spike: pane geometry

- [x] 1.1 Add a throwaway zero-size mod block that logs `layout()`, the window size (`globalThis.window.viewport_size()` in render) and `tabLayout(tab)` for the shown tab, then compare with a screenshot (`herdr-app status`, the app's screenshot tool)
- [x] 1.2 Confirm whether `layout()` gives the sidebar's current width (or only the configured `px`) and the `hidden` flags, and whether the `main` block's rect can be resolved from it
- [x] 1.3 Open a `kind: "window"`, `frame: "none"` overlay at the computed `main` rect. Check that it focuses itself and gets keys, that clicks in the sidebar still reach `tree-sidebar`, that losing focus can be detected, and whether `@web` panes hide under it
- [x] 1.4 Record the outcome in design.md. If the rect can't be computed within a few px, stop and switch to the follow-up: `rect` on `PaneInfo` in herdr-app

## 2. Pure model (`mods/easymotion/model.js`)

- [x] 2.1 `assignLabels(keys)`: alphabet `asdfghjklqweruiop`, one letter each up to 17 targets, two letters for all of them beyond that
- [x] 2.2 `orderTargets(published, panes)`: sidebar list, then tabs list (agents already in the sidebar keep their key and aren't duplicated), then panes top-left to bottom-right
- [x] 2.3 `match(labels, typed)` → `{ matching, done: key | null, dead: boolean }` for prefix narrowing, a completed jump and an unknown letter
- [x] 2.4 `paneRects(layoutTree, viewport, sidebarWidth, tabLayout, panes, gap)`: resolve the `main` rect, split it by weights, leave out minimized panes, keep only the zoom or zoom group
- [x] 2.5 `jumpCommand(key)` → `[command, args]` for space, tab, pane and agent
- [x] 2.6 `bun test` for 2.1–2.5 in `mods/easymotion/test/model.test.js`, covering the spec scenarios: few and many targets, same labels twice, prefix and backspace, unknown letter, zoomed tab, minimized pane

## 3. The easymotion mod

- [x] 3.1 `mod.json` (`"place": "none"`) and the `jsconfig.json` / `gpui-kit.d.ts` stubs as in the other mods
- [x] 3.2 Tracker role: `nextCommand()` loop for `start`; read the window size on render; on `start`, show the sidebar if it's hidden (remember that it was), publish the labels to `shared("easymotion")` and open the overlay at the `main` rect
- [x] 3.3 Overlay role: focus itself and handle keys (letters, Backspace, Esc, `ctrl-;`); update `typed` in shared state; run the jump through `run()`; on end, set `easymotion` to `null`, hide the sidebar again if 3.2 showed it, and close the overlay
- [x] 3.4 Overlay drawing: a 30% dark tint per pane rect (no blur), a large keycap at 70% opacity at each pane's center with the pane name under it, the typed part muted, and the MOTION pill with the typed keys
- [x] 3.5 Cancel on a click outside a pane label, on focus loss (armed after the first focus) and when `shared("easymotion")` turns `null` from outside (a label clicked in another mod)
- [x] 3.6 A shared keycap renderer (small and large sizes, colors from props with a theme fallback) that `tree-sidebar` and `tab-status` can copy. Mods can't import each other's files, so keep it to one small function

## 4. Owning mods draw their labels

- [x] 4.1 `tree-sidebar`: publish the ordered visible space and agent keys to `shared("easymotion.targets.sidebar")`, only when they changed
- [x] 4.2 `tree-sidebar`: while `shared("easymotion")` is set, draw the keycap at the start of each labelled row, dim rows that don't match, and on a keycap click run the jump and set `easymotion` to `null`
- [x] 4.3 `tab-status`: the same as 4.1 and 4.2 for tabs and the agents the tab bar shows
- [x] 4.4 Note the additions in `tree-sidebar/UPSTREAM.md` and `tab-status/UPSTREAM.md`
- [x] 4.5 Run the existing `bun test` suites of both mods

## 5. Wiring

- [x] 5.1 `layouts/ofir.json`: a zero-size `easymotion` block beside `copy-mode`, `history` and `navigator`, with the keycap colors as props
- [x] 5.2 `keys.json`: `"ctrl-;": "easymotion.start"`
- [x] 5.3 `package.toml`: a `[[files]]` entry linking `mods/easymotion` to `~/.config/herdr-app/mods/easymotion` with `poke = true`
- [x] 5.4 `dots lint`, `dots plan`, `dots apply`

## 6. Verify in the app

- [x] 6.1 Reload the linked mods (touch -h the mod link), check `herdr-app status` for mod errors, and take a screenshot with a motion active: labels on sidebar rows, tabs and pane centers
- [ ] 6.2 Walk the spec scenarios by hand: jump to an agent in another space, a pane, a tab and a space; prefix and Backspace; Esc; unknown letter; `ctrl-;` twice; clicking a sidebar label; a hidden sidebar; a zoomed tab; a minimized pane
- [x] 6.3 `openspec validate herdr-app-easymotion --strict`

## 7. leap-style labels

- [x] 7.1 `ALPHABET` = leap's `sfnjklhodweimbuyvrgtaqpcxz`; `assignLabels` keeps single letters for the first targets and turns the fewest tail letters into prefixes past 26
- [x] 7.2 `rankTargets`: panes by distance from the focused pane, tabs and sidebar rows by distance from the current one, the current ones last
- [x] 7.3 Tests updated: 29 pass
- [x] 7.4 Verified in the sandbox (`leap-start.png`): nearest panes `S` and `F`, the focused pane last

## 8. Single pane and zoom

- [x] 8.1 A tab with one visible pane gets no pane label
- [x] 8.2 A zoomed tab is unzoomed at start (`pane.zoom` mode off), zoomed back on cancel or a non-pane jump (`pane.zoom` / `pane.zoom_group` mode on), and left unzoomed when a pane is picked
- [x] 8.3 Verified in the sandbox: zoomed → unzoomed during the motion → zoomed again after Esc; unzoomed after picking a pane; `single-pane.png` has no pane label
- [x] 8.4 Picking the pane that was focused when the motion started zooms it back (verified in the sandbox)
- [x] 8.5 Priority groups reordered to panes → sidebar → tabs
- [x] 8.6 Past 26 targets every label is two letters, best first (`ss sf … fs ff …`), replacing `z` prefixes; verified live with 34 targets
- [x] 8.7 Two-letter labels spread over the best ⌈√n⌉ letters, by comfort (`ss sf fs sn ff ns …`); verified live: 34 targets use only `s f n j k l`
