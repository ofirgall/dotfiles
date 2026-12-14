# Spec Delta

## Purpose

A hover card on pull requests in herdr-app (tree-sidebar cards and the pull-requests panel) that shows a PR's state, description, size, reviewers, latest review comment and the agents working on its branch, without opening GitHub.

## ADDED Requirements

### Requirement: The card opens on a PR's id token or panel row
In the tree-sidebar cards view, resting the pointer on a PR's `#N` id token SHALL open that PR's hover card, on a space header's PR and on an agent row's own PR. No other token there SHALL open it. In the pull-requests panel, resting anywhere on an open or merged PR row SHALL open it.

#### Scenario: Hover a space header's PR id
- **WHEN** the pointer rests on `#42` in a space header in the tree-sidebar cards view
- **THEN** PR #42's hover card opens beside it

#### Scenario: Hover a PR row in the panel
- **WHEN** the pointer rests on the branch name of PR #42's row in the pull-requests panel
- **THEN** PR #42's hover card opens beside the row

### Requirement: Glyph tooltips stay
The PR status glyphs (conflict, checks, threads, review, merged, queued) SHALL keep their own tooltips. Only the `#N` token's title tooltip SHALL be replaced by the card.

#### Scenario: Hover a failing-checks glyph
- **WHEN** the pointer rests on a PR's failed-checks glyph
- **THEN** the tooltip "Checks failed" shows and no hover card opens

### Requirement: Hover timing matches the agent card
The card SHALL open 300 ms after the pointer comes to rest on `#N`. When another PR card is already open, it SHALL switch after 120 ms. The card SHALL close 80 ms after the pointer has left both the token and the card, so the pointer can cross from the token onto the card. At most one hover card (PR or agent) SHALL be open per surface at a time.

#### Scenario: Cross onto the card
- **WHEN** a PR card is open and the pointer moves from `#N` onto the card
- **THEN** the card stays open

#### Scenario: Leave both
- **WHEN** the pointer leaves the token and the card
- **THEN** the card closes about 80 ms later

#### Scenario: Pass over quickly
- **WHEN** the pointer crosses `#N` in under 300 ms
- **THEN** no card opens

### Requirement: The card unrolls from the row's edge
An opening card SHALL unroll from the row's edge to its full width and fade in, with the same timing as the agent hover card. A press on the row or a drag in progress SHALL close the card or keep it from opening.

#### Scenario: Open animation
- **WHEN** a PR card opens
- **THEN** it grows from zero to full width from the row's edge while fading in

### Requirement: Card header and state
The card SHALL show the PR's title and `#N`, and its state: open, draft, in the merge queue, or merged (with the merge age). It SHALL also show the author and the PR's age.

#### Scenario: Draft PR
- **WHEN** the card opens for a draft PR opened 3 days ago by `alice`
- **THEN** it shows the title, `#N`, a draft state, `alice` and `3d`

#### Scenario: Merged PR
- **WHEN** the card opens for a PR merged 2 hours ago
- **THEN** it shows a merged state with `2h`

### Requirement: Checks and review summary
For an open PR, the card SHALL show the checks rollup with pass, fail, running and skipped counts, and list the failing and running checks by name. It SHALL also show the review decision and the counts of open human and bot threads. A merged PR SHALL show none of these.

#### Scenario: Failing checks
- **WHEN** an open PR has 2 failing and 10 passing checks
- **THEN** the card lists the 2 failing checks by name and shows the pass count 10

### Requirement: Description excerpt
The card SHALL show an excerpt of the PR's description as plain text: markdown marks, HTML comments, images and code fences removed, at most a few lines. A PR with an empty description SHALL show no description section.

#### Scenario: Description with a template comment
- **WHEN** a PR body starts with an HTML comment followed by "Adds the X flag"
- **THEN** the excerpt starts with "Adds the X flag"

### Requirement: Diff size
The card SHALL show the PR's additions, deletions and number of changed files, as `+A −D · F files`.

#### Scenario: Diff size shown
- **WHEN** a PR adds 120 lines, deletes 30 and touches 4 files
- **THEN** the card shows `+120 −30 · 4 files`

### Requirement: Reviewers
The card SHALL list the PR's reviewers: each one who has reviewed, with their latest verdict (approved, changes requested, commented), and each requested reviewer or team that has not reviewed yet, as pending. The PR's author SHALL NOT be listed.

#### Scenario: Mixed reviewers
- **WHEN** `bob` approved, `carol` requested changes and team `infra` is requested
- **THEN** the card lists bob as approved, carol as changes requested and infra as pending

### Requirement: Latest review comment
The card SHALL show the newest comment of an unresolved review thread written by a human other than the viewer. It SHALL show the comment's author, its age and a plain-text excerpt of a few lines. Without such a thread, the card SHALL show no comment section.

#### Scenario: Unresolved human thread
- **WHEN** `bob` left the newest comment on an unresolved thread 1 hour ago
- **THEN** the card shows bob, `1h` and the comment's opening lines

#### Scenario: Only bot threads
- **WHEN** a PR's only unresolved threads are from bots
- **THEN** the card shows no comment section

### Requirement: Linked agents
The card SHALL list the agents in herdr whose checkout is on the PR's head branch. Each entry SHALL show the agent's status mark, name and space. Clicking an entry SHALL focus that agent. A PR with no such agent SHALL show the space on that branch if there is one, and otherwise no linked section.

#### Scenario: Agent on the branch
- **WHEN** an agent in space `dotfiles-pr` is working on the PR's branch
- **THEN** the card lists it with its status, and clicking it focuses that agent

#### Scenario: No agent
- **WHEN** no agent or space is on the PR's branch
- **THEN** the card shows no linked section

### Requirement: Extra PR facts come from the details poll
The description, diff size, reviewers and latest human comment SHALL be fetched in the pull-requests poller's details request. That request runs only for open PRs whose fingerprint changed, and on the periodic full refresh. The facts SHALL be stored on each PR in the shared `ofir.pull-requests` doc. The listing request SHALL NOT grow. A merged PR SHALL show only what the listing gives.

#### Scenario: Unchanged PR
- **WHEN** a poll finds a PR whose fingerprint did not change
- **THEN** no details request runs for it, and its stored description, diff size, reviewers and comment are kept

#### Scenario: Card before details arrive
- **WHEN** a PR's details have not been fetched yet
- **THEN** the card shows what it has and leaves out the missing sections, without an error
