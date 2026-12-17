# Tasks

## 1. Fork label

- [x] 1.1 `hooks/herdr-transcript.sh`: on SessionStart, look the session up as a child in `claude-forks.tsv`; set `claude.forked_from=<parent>` when listed, `claude.forked_from=` when not (D1)
- [x] 1.2 Shell test of the hook's label: temp tsv, stub `hc`; a first start, a resumed fork, a `/clear` session

## 2. Shared helper and props

- [x] 2.1 `tree-sidebar/glyphs.js`: `DEFAULT_FORK_GLYPH` and `forkOf(labels)`; copy byte-identical to `tab-status/glyphs.js`; tests
- [x] 2.2 `fork_glyph` prop in `tree-sidebar/props.js` and `tab-status/status.js` (`""` turns the mark off); tests

## 3. Marks

- [x] 3.1 Sidebar: the fork glyph in `agentRow` after the name, before the detail (D2)
- [x] 3.2 Tab bar: the fork glyph after the program (or review) icon, from the lead pane's terminal labels (D2)

## 4. Nested link cards

- [x] 4.1 `lineage.js` / `readLineage`: keep each link's `parsePeek` result; test
- [x] 4.2 `peek-card.js`: lineage links as hover triggers with a nested `Popup`; the not-running stand-in agent and its "not running" pill; `nested` drops the triggers (D3)
- [x] 4.3 `main.js`: link hover on `innerHover` (`link:<id>`), `"side"` to the outer card, `wantPeek` for a running link's agent

## 5. Docs and checks

- [x] 5.1 READMEs: the fork mark and `fork_glyph` in both mods, nested link cards in the sidebar's Hover card section
- [x] 5.2 `bun test` in both mods, `herdr-app check` both mods
- [x] 5.3 Sandbox herdr-app screenshots: a fork's row and tab, a nested card for a running link and for a not-running one, a resumed fork keeping its mark
