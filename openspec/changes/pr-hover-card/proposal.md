# Proposal

## Why

Agent rows in herdr-app's tree-sidebar have a hover card that shows what an agent is doing at a glance. Pull requests only have one-line tooltips per glyph. To see a PR's description, size, who reviews it, what the last reviewer said, or which agent is working on it, you have to open GitHub. A PR hover card in the same style puts that beside the row.

## What Changes

- A hover card opens when the pointer rests on a PR's `#N` id token in tree-sidebar, or anywhere on a PR row in the pull-requests panel. This applies in two places:
  - the tree-sidebar cards, on a space header and on an agent row whose checkout has its own PR;
  - the pull-requests panel, anywhere on a PR row.
- The per-glyph tooltips (conflict, checks, threads, review) stay as they are. Only the `#N` token opens the card, and it replaces only that token's title tooltip.
- The card feels like the agent card. It opens after 300 ms and switches between PRs after 120 ms. It closes 80 ms after the pointer leaves both the token and the card. It unrolls from the row's edge and stays open while the pointer is on it. It has no fold sections.
- Card content:
  - **Header:** title, state (open, draft, queued, merged) and `#N`.
  - **Facts already in the doc:** author and age, review decision, open thread counts, the checks rollup and its failing or running checks.
  - **New facts:** a description excerpt, diff size (+additions / −deletions, files changed), reviewers with their verdicts, and the latest unresolved human review comment with its author.
  - **Linked agent:** the agents working on the PR's branch (status and name) and their space. Clicking one focuses that agent.
- The pull-requests poller's details query (`github.js` `detailDocument`) fetches the new fields. It still runs only for open PRs whose fingerprint changed, plus the 15-minute full refresh. The new fields are stored on each PR in the `ofir.pull-requests` doc, so both mods read them from there.
- tree-sidebar publishes which agents sit on which branch, as a shared value. The pull-requests panel uses it for its Linked agent section.

## Capabilities

### New Capabilities
- `herdr-pr-hover-card`: the PR hover card in herdr-app: where it opens, how it behaves, what it shows, the extra PR facts the poller stores for it, and the branch-to-agent link.

### Modified Capabilities
<!-- none: the pull-requests and tree-sidebar mods have no spec yet -->

## Impact

- `packages/herdr/herdr-app/mods/pull-requests/`:
  - `github.js`: a larger Detail fragment, and `detailFrom` / `applyDetail` handle the new fields.
  - `main.js`: hover state and the card on `#N`.
  - a new card module.
  - tests.
- `packages/herdr/herdr-app/mods/tree-sidebar/`:
  - `render/cards.js` `prBits`: the id token gets the card.
  - `main.js`: hover state for PR cards, and publishing branch agents.
  - a copy of the card module, with a test that keeps the two copies equal, as `doc.js` already does.
  - README sections.
- GitHub rate budget: the details query costs a little more per changed PR. The listing tier is unchanged.
