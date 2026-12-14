# Tasks

## 1. Extra PR facts in the details poll (pull-requests)

- [x] 1.1 Extend the `detailDocument` Detail fragment in `pull-requests/github.js` with body, additions, deletions, changedFiles, latestReviews, requested reviewer names, and comment body/createdAt. Verify with a `github.test.js` assertion on the document text.
- [x] 1.2 Extend `detailFrom` / `applyDetail` to produce and copy body (cut to 800 characters), diff size, reviewers, requested reviewers and the newest human unresolved comment (skipping the viewer and bots, cut to 400 characters). Verify with `github.test.js` cases: mixed reviewers, bot-only threads, viewer's own thread, a long body, and a detail missing the new fields.
- [x] 1.3 Check that `poller.test.js` still passes and that a cached old-shape detail merges without errors. Verify with `bun test` in `pull-requests/`.
- [x] 1.4 Document the new doc fields in `pull-requests/README.md`, and verify that the section names each field.

## 2. Shared card helpers and hover controller

- [x] 2.1 Write `tree-sidebar/pr-peek.js` (`excerpt`, `reviewerList`, `ago`, `diffLine`) with `tree-sidebar/test/pr-peek.test.js`. Cover: an HTML comment template, images and fences, author dropped from reviewers, reviewer order, `+120 −30 · 4 files`. Verify that `bun test test/pr-peek.test.js` passes.
- [x] 2.2 Write `tree-sidebar/hover.js` (`makeHover`: open 300 ms, switch 120 ms, close 80 ms, arm a frame later, opaque keys, `close()`) with `tree-sidebar/test/hover.test.js` using a fake sleep. Cover: rest opens, a quick pass doesn't, crossing onto the card keeps it open, leaving both closes, a stale timer is ignored. Verify that the test passes.
- [x] 2.3 Write `tree-sidebar/pr-card.js`: `prCard(t, c, pr, opts)` draws the header (title, `#N`, state, author, age), the checks rollup and failing/running names, review and threads, description excerpt, diff size, reviewers, latest comment and linked agents. It leaves out missing sections and unrolls like `peek-card.js`. Verify that it loads in the running app (step 3.4).
- [x] 2.4 Copy `pr-peek.js`, `pr-card.js` and `hover.js` into `pull-requests/`, and add `pull-requests/test/pr-card-sync.test.js` asserting byte-equality with the tree-sidebar copies. Verify that `bun test` passes in `pull-requests/`.

## 3. Card in tree-sidebar

- [x] 3.1 Move the agent card in `tree-sidebar/main.js` onto `makeHover` (keys `agent:<address>`), replacing `peekShown/peekOver/peekTimer/hoverPeek/armPeek`. Verify that `bun test` passes in `tree-sidebar/` and that the agent card still opens, switches and closes in the app.
- [x] 3.2 Build the branch → { agents, spaces } map from `this.git` after each check pass. Publish it as `tree-sidebar.branch-agents` only when it changed, and expose it in the cards ctx. Verify with a pure `branchAgents()` test in `test/pr-tokens.test.js`.
- [x] 3.3 In `render/cards.js` `prBits`, wrap the `id` token in `prCard` (key `pr:<idPrefix><url>`) and drop only its tooltip. Linked agents click to `agent.focus` and spaces to `space.select`, and a press closes the card. Verify in the app that glyph tooltips still show.
- [ ] 3.4 Reload the mod (`touch -h` the mod link), then hover `#N` on a space header and on an agent row. Check timing, the unroll, every section and a linked agent click, and take a screenshot before calling it done.
- [x] 3.5 Add a "PR hover card" section to `tree-sidebar/README.md` (where it opens, sections, data source, copied files). Verify that it matches the behavior seen in 3.4.

## 4. Card in the pull-requests panel

- [x] 4.1 In `pull-requests/main.js`, add a `makeHover` instance and make `#N` in `prRow` its own hover target holding `prCard`. Drop the row's title tooltip, keep the glyph rendering, and close the card on press. Linked agents come from `shared("tree-sidebar.branch-agents")`, resolved against `agents()` / `spaces()`. Verify that `bun test` passes.
- [ ] 4.2 Reload and hover `#N` on an open and on a merged panel row. Check that the merged row shows only listing facts, that clicking a linked agent focuses it, and that clicking `#N` still opens the PR. Take a screenshot.
- [x] 4.3 Add a "Hover card" section to `pull-requests/README.md`, and verify that it matches 4.2.

## 5. Integration

- [ ] 5.1 With both surfaces visible, check that only one card is open per surface, that cards switch between a PR and an agent in tree-sidebar, and that after a full refresh (or by forcing a details fetch) the new fields appear on PRs created before the change.

## Workflow follow-up

- Commit with the attribution lines, then archive the change with `/opsx:archive` after it is verified in the app.
