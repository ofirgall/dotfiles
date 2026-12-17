# pull-requests

A panel listing your open and recently merged GitHub pull requests, grouped by
repository. Port of the fork's pull request sidebar section.

- Repositories come from the `origin` remote of every space's folder (worktrees
  of one repo count once), or from the `repos` prop.
- One window polls GitHub with `gh api graphql` (a lease in the shared doc
  `herdr.pull-requests` keeps it to one); every window follows the doc and redraws.
- A listing runs every poll (one request for all repos); a details request runs
  only for open PRs that changed, plus a full refresh every 15 minutes. Polling
  waits out a low rate budget (under 500 points left) and backs off on failures.
- Needs the GitHub CLI (`gh auth login`). If `gh` cannot run, one toast says so and
  the panel shows the error. A failed repo keeps its previous PRs.

## Look

Per repo: a heading (name, rule, open count; a warning sign when its poll failed;
click opens its pull request list; a repo with no open or recently merged PR and no error is left
out), then its open PRs newest first, then its recently merged
ones, most recently merged first. Per PR: `#N branch`, then glyphs, then the checks
toggle at the right edge. Glyph order: conflict, review (approved / changes
requested / review required), unresolved human threads, bot threads, merge queue,
merged, checks. Drafts and merged PRs are dimmed. Click a row to open the PR.
The checks toggle expands failing and running checks (click one to open its run),
then a line with passed, skipped and further counts linking to the PR's checks page.
Which PRs are expanded is not saved. Merged PRs show for `merged_hours` hours.

Glyphs are Nerd Font icons: set `glyph_font` to a Nerd Font installed on the system.

## Per-PR doc fields

Open PRs in the shared doc carry, besides the glyph data (`review`, `ci`, `checks`,
`threads`, ...), these fields from the details request. They are absent until the
PR's details arrive (and on merged PRs, or when cached before they existed):

| Field | |
|---|---|
| `created_at` | ISO time the PR was opened (also set on merged PRs by the listing). |
| `body` | Description, trimmed, cut at 800 chars (`""` when empty). |
| `additions`, `deletions`, `files` | Line and changed-file counts (numbers). |
| `reviewers` | `[{ login, state }]`, each reviewer's latest review; `state` is `approved`, `changes`, `commented`, `dismissed` or `pending`. |
| `requested` | `[name]`: pending review requests (user login or team name). |
| `comment` | `{ author, at (ISO time), body (cut at 400) }`: last comment of the newest unresolved thread started by a human other than you; `null` when none. |

## Hover card

Resting the pointer anywhere on a PR row (open or merged) opens a card beside it, drawn by `pr-card.js`
from the doc: title, author, age, description excerpt, diff size, reviewers, last comment and CI
checks. Merged rows have only the listing facts, since their details are not fetched. The row's
title tooltip is gone (the card carries it). Clicking the row still opens the PR; pressing on it
closes the card.

Agents (else spaces) on the PR's branch are listed at the bottom and clicking one focuses it
(`agent.focus`, or `space.select` when only a space matches). They come from the shared value
`tree-sidebar.branch-agents`, so `tree-sidebar` must be in the layout; without it the card has
no linked section. Matching is by branch name.

`hover.js`, `pr-card.js` and `pr-peek.js` are byte-identical copies of `tree-sidebar`'s
(`test/pr-card-sync.test.js` keeps them equal): change them there and copy.

## Props

| Prop | Default | |
|---|---|---|
| `poll_seconds` | `120` | Poll interval, clamped 15..3600. |
| `merged_hours` | `5` | Show PRs merged this recently; `0` hides merged PRs. |
| `space_merged_days` | `14` | Keep merged PRs this long in the doc (not the panel) so the tree-sidebar marks spaces whose branch merged; `0` limits it to `merged_hours`. |
| `user` | `"@me"` | PR author to list. |
| `gh` | `"gh"` | The GitHub CLI to run. |
| `repos` | `null` | `["owner/name"]`: watch these instead of the spaces' remotes. |
| `lease_ms` | `3 * poll_seconds * 1000` | How long a poller's claim lasts. |
| `node` | `"pull-requests"` | The layout block holding the panel: clicking the header collapses it to the header (kept in the shared value `pull-requests.collapsed`). Open, the block is resized to its content and never stays taller: dragging it taller springs back, a block dragged smaller stays (and scrolls), and it follows the content as PRs come and go. Its `min` must be 32 or less. |
| `glyph_font` | `"JetBrainsMono Nerd Font"` | Font for the status glyphs. |
| `colors` | theme | `#rgb`, `#rrggbb` or `#rrggbbaa` per key: `conflict` (ansi1), `approved` (ansi2), `changes` (ansi1), `review` (ansi4), `human_threads` (ansi3), `bot_threads` (ansi3), `ci_pass` (ansi2), `ci_fail` (ansi1), `ci_run` (ansi11), `queued` (ansi11), `merged` (ansi5), `id` (dim), `header` (dim). |

Props in the `ofir` layout (`.local/layouts/ofir.json`, from `[ui.sidebar.pull_requests.colors]` and
`[pull_requests]` of the fork config):

```json
{ "poll_seconds": 60, "merged_hours": 5, "user": "@me",
  "colors": { "conflict": "#f38ba8", "approved": "#a6e3a1", "changes": "#f38ba8", "review": "#89b4fa",
              "human_threads": "#f9e2af", "bot_threads": "#f9e2af", "ci_pass": "#a6e3a1", "ci_fail": "#f38ba8",
              "ci_run": "#f8921a", "queued": "#f8921a", "merged": "#cba6f7", "id": "#5c6fae" } }
```

## Files

`main.js` view, poll loop and doc follower. `poller.js` one poll cycle. `doc.js`
copy of `tree-sidebar/doc.js` (a test keeps them equal). `repos.js`, `budget.js`,
`github.js`, `lease.js`, `glyphs.js` pure logic. `test/` bun tests.
