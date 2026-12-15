# Design

## Context

For motivation see proposal.md; for behaviour see specs/herdr-jump-hints.

These constraints from the herdr-app mod API shape the design:

- **No geometry.** `panes()` has no rect. Overlays take window-relative `at: {x, y}` plus a width and height. `layout()` returns the layout tree, typed `unknown`. `tabLayout(tab)` returns a tab's split tree with weights. The window size can be read only during a render (`globalThis.window.viewport_size()`, as `copy-mode` does).
- **Rows are private to their mods.** Only `tree-sidebar` knows its row order. That order depends on skipped spaces, folded spaces, worktree nesting and sub-agents. Likewise only `tab-status` knows which tabs and agents it shows.
- **Keyboard capture.** The `copy-mode` pattern already works for this: a zero-size layout block receives the key command and opens an overlay that focuses itself and takes keys.
- **Cross-mod state.** `setShared(key, value)` re-renders every mod, so it can carry the motion state to `tree-sidebar` and `tab-status`.

## Goals / Non-Goals

**Goals:**
- Labels appear in place: sidebar rows, tabs and pane centers. No separate picker list.
- No changes to the herdr-app source are required.
- The pure logic (ordering, labels, matching, pane geometry) lives in `model.js` with tests, as the other mods do.

**Non-Goals:**
- Labels inside terminal text (URLs, words). `extrakto` already covers that.
- Labels on the pull-requests list, the files and changes panels, or `@web` page contents.
- Making the start key configurable through props.

## Decisions

### 1. One mod with two roles, like `copy-mode`
`mods/easymotion` runs in two places:

1. **A zero-size block** in `layouts/ofir.json` (the tracker). It:
   - receives `easymotion.start`;
   - reads the window size on each render;
   - opens the overlay.
2. **The overlay.** It:
   - holds the keyboard;
   - owns the motion state;
   - draws the pane tint and the pane labels;
   - runs the jump.

*Alternative:* a dialog with a list of targets, as `navigator` does. Rejected: the point is labels where the targets already are.

### 2. The overlay covers the tab area only
The overlay is `kind: "window"`, `frame: "none"`, placed exactly over the `main` block's rect.

- The sidebar and tab bar stay uncovered, so their own mods draw their labels and receive clicks on them.
- A click on the overlay outside a pane label cancels the motion.
- The overlay focuses itself when it opens (window overlays don't take the keyboard by default). If it loses focus, for example after a click in the sidebar, the motion cancels.

*Alternative:* a full-window overlay. Rejected: it would swallow clicks on sidebar labels and would have to know where sidebar rows are.

### 3. Shared state contract
Two keys carry the state between mods.

**`easymotion`** is published by the overlay, or `null` when no motion is active:

```js
{ typed: "s", labels: { "space:<id>": "a", "agent:<terminal>": "sd", "tab:<id>": "j", "pane:<id>": "u" } }
```

Target keys are `kind:id`. Agents are keyed by terminal address, so one agent carries the same label in the sidebar and in the tab bar.

**`easymotion.targets.sidebar`** and **`easymotion.targets.tabs`** hold the ordered targets each owning mod shows, one key per mod so the two never merge writes into one value:

```js
shared("easymotion.targets.sidebar") // ["space:…", "agent:…", …]
shared("easymotion.targets.tabs")    // ["tab:…", …]
```

- **Who writes it:** `tree-sidebar` and `tab-status` each publish their own key during render, only when the list changed, so publishing can't loop.
- **Who reads it:** easymotion uses these lists for ordering and appends the panes itself.
- **Why:** this reuses each mod's real visible order instead of copying tree-sidebar's tree rules.

**Drawing:** `tree-sidebar` and `tab-status` read `shared("easymotion")`. A row whose key has a label gets a small keycap at the row's start (the slot the jump number uses). A row that doesn't match the typed prefix dims. Neither mod does anything else while a motion is active.

**Clicks:** clicking a keycap in the sidebar or tab bar runs the target's command in that mod and then sets `easymotion` to `null`. The overlay closes when it sees that.

### 4. Label assignment (leap.nvim style)
Labels follow leap.nvim, which the person already uses through KoalaVim (it keeps leap's defaults):

- **Order:** `sfnjklhodweimbuyvrgtaqpcxz`, leap's default `labels` without `/`, which isn't a letter.
- **Priority by closeness, as leap gives the nearest matches the first labels:**
  - panes by center distance from the focused pane;
  - then sidebar rows by index distance from the current row (the focused agent's row, else the current space's);
  - then tabs by index distance from the current tab.

  The focused pane, row and tab come last in their group. An agent in both lists keeps its sidebar entry (`rankTargets` in model.js). The sidebar comes before the tabs at the person's request.
- **Overflow:** past 26 targets, every label is two letters made only from the best ⌈√n⌉ letters, for both keys. With 34 targets that is `s f n j k l`, all on the home row. Pairs go out by comfort (the sum of both letters' ranks; ties: the better first letter): `ss sf fs sn ff ns sj …`. Uniform length keeps labels prefix-free, and keys beyond 676 stay unlabelled. *Rejected, at the person's request:* hop-style tail prefixes (`zs zf …`), and `s`-first doubles (`ss sf … sz` before any `f…`), which piled 26 labels on one prefix and reached far letters.

Labels change when the focus moves, but are the same for the same screen and focus.

*Earlier choice:* a fixed `asdfghjklqweruiop` alphabet with uniform lengths and fixed sidebar-first order. Replaced at the person's request: home-row priority like leap.

### 5. Pane geometry, computed
The pane rects are worked out in `model.js`:

1. Take the window size and the `layout()` tree.
2. Resolve the `px` and `weight` sizes along the path to the block whose `content.tab === "active"`, honouring `hidden` and the sidebar's current width (`shared("sidebar.width")`, or the folded 44 / 76).
3. Subtract dividers, giving the `main` rect.
4. Split that rect by `tabLayout(tab)` weights, subtracting the pane `gap`.
5. Leave out minimized panes. If the tab is zoomed, use only the zoomed pane or zoom group.

A label sits at the center of each rect, so the computed rects can be off by tens of pixels without the label landing in the wrong pane.

*Alternative (follow-up):* herdr-app reports a live `rect` on each `PaneInfo`. That would remove this code entirely. It's not required here; see Risks.

### 6. Jump commands
| Target | Command |
|---|---|
| space | `space.select {id}` |
| tab | `tab.select {id}` |
| pane | `pane.focus {pane}` |
| agent | `agent.focus {terminal}` |

Each jump is one `run()` call; the app shows the agent's space and tab itself.

### 7. Look
The look follows the preview: lavender keycaps (fill `#dccbff` to `#c6a6ff`, ink `#1b1238`), large pane keycaps at 70% opacity with a name tag under them, a 30% dark tint on panes, no blur, and a MOTION pill showing the typed keys.

The preview used CSS. If gpui-kit has no gradients, the keycaps fall back to solid `#d6c2ff` with a 1px `#c6a6ff` ring and a soft shadow. Colors come from the theme where it has them (`accent`), and the lavender values are props in `layouts/ofir.json`.

### 8. Start key `ctrl-;`
`ctrl-;` takes a single press and collides with nothing. These were checked against `keys.json`, zsh, the agents, and every KoalaVim env (KoalaVim plus its plugins):

| Key | Rejected because |
|---|---|
| `alt-j` | KoalaVim maps it to "next git hunk" in gitsigns, codediff and nvim-tree |
| `alt-f` | it takes readline forward-word, plus Telescope's and the Snacks picker's `<a-f>` |
| `ctrl-b f` | `fork.tab` already uses it |
| Tab Tab | it collides with shell completion |

A global herdr-app binding takes the key before the terminal program sees it, so `nvim-aware` never forwards `ctrl-;` to KoalaVim.

### 9. Spike findings (task 1)
These were measured in a sandbox window at zoom 1.1, with a 3-pane tab.

- **`layout()` is the layout JSON as written.** Sizes are `px` or `weight`, with `hidden`, `divider` and the `pane.gap`. It holds no resolved pixels and no runtime sidebar width; `resizable: false` makes the declared `px` the real width. Find the tab area by walking the tree for `content.tab === "active"`.
- **`tabLayout(tab)`** returns `{root: {kind: row|column|pane, id, weight, children}, zoomed, focused, …}`. Pane ids match `panes()[i].pane`, and `focused()` gives the tab.
- **Zoom (`z = settings().zoom`):** `viewport_size()` and overlay `at` are window px, unzoomed. Layout `px` sizes, overlay `width`/`height` and px drawn inside the overlay are all multiplied by `z`. Resolve rects in window px with `px*z`, then open the overlay at `{x, y}` with `width: w/z, height: h/z`, and divide offsets drawn inside it by `z`.
- **Accuracy:** pane centers came out within about 2px. The 1px divider appears unscaled.
- **Overlay:** `kind: "window", frame: "none"` covers the rect exactly, sits above the terminals, and leaves the sidebar and tab bar uncovered. `kind: "popup"` didn't size to the rect (it rendered a strip), so it's rejected.
- **Focus:** `cx.focus_handle()` then `.focus()`, again after 50 and 600 ms, as copy-mode does; render with `.track_focus(h).on_key_down(…)`. A plain FocusHandle has no blur hook, so poll `h.is_focused()` with `cx.timer.every(200, …)` and cancel when it turns false. Windows ignore a bare `overlay.close`, so Esc is handled in `on_key_down`, and the mod closes itself with `closeOverlay(id)`.
- **Scripted keys:** `herdr-app do easymotion.key-a` reaches the mod's `nextCommand()`. Like copy-mode, the mod accepts `key-<k>` commands so motions can be tested without a real keyboard.
- **`herdr-app check`:** outside a live window `focused()` is null, so guard `focused()` and `tabLayout()`.
- Not covered by the spike: minimized panes, zoom groups, a hidden sidebar and pane headers. The model handles them from `tabLayout().zoomed` and `panes()[i].minimized`, and tests cover them.

## Risks / Trade-offs

- **`layout()` exposes no resolved sizes** → resolved from declared sizes × zoom (decision 9). This was measured accurate to about 2px. A resizable sidebar or pane headers would need the follow-up: `rect` on `PaneInfo` in herdr-app.
- **`@web` panes hide while a popup is open**, and possibly under a window overlay → accept it: the label still marks where the pane is. Check during the spike.
- **Focus-loss cancel may misfire** if opening the overlay briefly steals focus → arm the blur handler only after the overlay has focused itself, as `copy-mode` retries focus on a timer.
- **Publishing targets from render** could loop if a list is rebuilt every time → compare with the last published list and publish only on change.
- **`tree-sidebar` and `tab-status` track upstream** (`UPSTREAM.md`) → keep the edit small and in one place: a keycap renderer plus a dim check, noted in each `UPSTREAM.md`.

## Migration Plan

This is purely additive: a new mod, one layout block, one key, and small render hooks in two mods.

Rollback: remove the `ctrl-;` binding and the layout block. `tree-sidebar` and `tab-status` draw nothing extra while `shared("easymotion")` is null.
