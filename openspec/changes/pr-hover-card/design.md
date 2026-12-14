# Design

## Context

- tree-sidebar's agent hover card has two parts:
  - `render/peek-card.js` builds the card: a `Popup` anchored `left_center`. Its clip goes from 0 to 380 px wide, with `armed` set one frame later.
  - `main.js` holds the open state: `peekShown`, `peekOver {row, card}`, `peekTimer`, `hoverPeek` and `armPeek`, with timings of 300 / 120 / 80 ms. That state lives in the view, not in a HoverCard, because base's HoverCard lost its state on a press inside it.
- PR data is in the `ofir.pull-requests` doc, which the pull-requests poller writes. Each poll runs in two tiers:
  - a cheap listing of every repo;
  - `detailDocument` for open PRs whose fingerprint changed, plus a full refresh every 15 minutes.

  `detailFrom` / `applyDetail` merge the details into each PR.
- tree-sidebar reads the doc into `this.prs` (by branch) and draws PR tokens with `prBits` in `render/cards.js`.
- The pull-requests panel draws rows with `prRow` in its `main.js`.
- Mods cannot import each other. A file both mods need is copied, and a byte-equality test keeps the copies the same (`pull-requests/test/doc-sync.test.js`).
- Only tree-sidebar knows which agent is on which branch. It learns that by running `git` per pane folder into `this.git`.

## Goals / Non-Goals

**Goals:**
- One card, drawn by the same code on both surfaces.
- No more GitHub calls than today: the extra facts ride along on the details request.

**Non-Goals:**
- Fold sections, clickable checks or threads inside the card, or actions such as checkout or merge. Only the linked agents are clickable.
- Details for merged PRs. The merged listing stays lean.
- Cards in tree-sidebar's non-cards (text rows) style.

## Decisions

### 1. Two shared files, copied into both mods

- **`pr-peek.js` (pure, tested):**
  - `excerpt(markdown, chars)` strips HTML comments, images, code fences and markdown marks, then trims.
  - `reviewerList(pr)` merges reviewers who reviewed with requested reviewers, drops the author, and orders them: changes, approved, commented, pending.
  - `ago(iso, now)` and `diffLine(pr)`.
- **`pr-card.js` (render):** `prCard(t, c, pr, { linked, armed, now, font, hover, focus })` returns the clipped card. `c` is the PR palette, so both mods color the glyphs the same way.

Both files sit at each mod's top level, so their import paths are identical (`gpui-kit`, `gpui-base`, `./pr-peek.js`). They import nothing mod-specific: `alpha` and the status color come in through arguments. `pull-requests/test/pr-card-sync.test.js` asserts that both pairs are byte-equal.
*Alternative:* a shared package outside `mods/`. Rejected because the mod loader resolves only `gpui-*`, `herdr` and relative paths inside the mod.

### 2. A small hover controller module, also shared

`hover.js` exports `makeHover({ sleep, onChange, openMs: 300, switchMs: 120, closeMs: 80 })`. It returns `{ shown, armed, over(key, part, hovered, cx), close() }` and runs the timing logic that `hoverPeek` / `armPeek` run today, keyed by an opaque string.

- tree-sidebar moves its agent card onto it, with keys `agent:<address>`. PR cards use `pr:<idPrefix><url>`.
- Because one controller drives both kinds of card, at most one card is open per surface.
- The pull-requests panel gets its own instance.

The file is copied into both mods, and the sync test checks it. It is tested with a fake sleep: open after rest, switch, cross onto the card, close, stale timers.
*Alternative:* duplicate the logic in the panel. Rejected because the two copies would drift.

### 3. Extend the Detail fragment only

Added to `detailDocument`'s fragment:

```graphql
body additions deletions changedFiles
latestReviews(first: 20) { nodes { author { login } state } }
reviewRequests(first: 10) { totalCount nodes { requestedReviewer {
  ... on User { login } ... on Team { name } ... on Mannequin { login } } } }
reviewThreads(first: 30) { nodes { isResolved comments(last: 1) { nodes {
  author { __typename login } body createdAt } } } }
```

`detailFrom` returns `{ body, additions, deletions, files, reviewers: [{ login, state }], requested: [name], comment: { author, at, body } | null }`. To keep the doc small:

- `body` is cut to 800 characters before it is stored, and comment bodies to 400.
- `comment` is the newest unresolved thread's last comment, skipping the viewer and bots, which is the same filter as the human thread count.

`applyDetail` copies these fields onto the PR. A cached detail from before this change lacks them, and the card leaves those sections out. The next full refresh fills them in.

The fingerprint is unchanged. `updatedAt` already moves when the body changes or a review or comment arrives.
*Alternative:* fetch on hover with `gh pr view`. Rejected: it adds latency, costs a call per hover, and the panel window may not hold the lease.

### 4. Linked agents through a shared value

- tree-sidebar already knows, per agent, the branch of its folder (`agentWhere` → `this.git[k].branch`). After each git check pass it publishes `setShared("tree-sidebar.branch-agents", { [branch]: { agents: [address], spaces: [spaceId] } })`. It writes only when the JSON changed.
- tree-sidebar's own card builds the same map directly, without the shared value.
- The panel reads `shared(...)` when a card opens. It resolves addresses against live `agents()` (status, name) and `spaces()` (space name), so statuses are never stale.
- Clicking an entry runs `agent.focus { terminal }`. A space-only entry runs `space.select`.
- Matching is by branch name only, the same as `prsByBranch` (PRs from different repos with one branch name are rare). Default branches are excluded.

*Alternative:* the panel runs its own `git` checks. Rejected: that duplicates tree-sidebar's per-folder git polling.

### 5. Where the card hangs

- **tree-sidebar:** `prBits` wraps only the `kind === "id"` token in a `Popup` (`left_center`, the same as the agent card). Its `.tooltip(k.tip)` is dropped while `ctx.prPeek` exists. The other tokens keep `tooltip`.
- **Panel:** the `#N` div becomes its own hoverable element inside `prRow`. The row's `.tooltip(pr.title)` is removed, because the card now carries the title. A click on `#N` still bubbles to the row and opens the PR.
- A press closes the card (`hover.close()`), as `pressAgent` does today.

## Risks / Trade-offs

- [Byte-equal copies are easy to forget] → The sync test fails `bun test` in pull-requests, and the README notes which files are copies.
- [Bigger details request costs more rate points] → It adds about 20 + 10 nodes per changed PR and is still in the details tier. The budget guard (under 500 points left, wait) already covers it.
- [The doc grows with bodies] → Bodies are capped at 800 and 400 characters, for 25 open PRs per repo at most.
- [`shared()` may not trigger a redraw in the panel] → Linked agents are read when the card renders. The card redraws on hover and on doc changes, so staleness lasts at most until the next pointer move.
- [The Popup on a small `#N` target is fiddly] → The 80 ms close delay and card hover let the pointer travel. The token gets `px(3)` padding (already present for linked ids).

## Migration Plan

- There is no migration. Existing doc entries lack the new fields until their next details fetch or the full refresh (15 minutes at most).
- Rollback is a revert. The old code ignores the extra fields.
