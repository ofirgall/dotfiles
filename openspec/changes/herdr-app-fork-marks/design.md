# Design

## Context

- `herdr-app-fork-chats` (not archived yet) records lineage in
  `~/.local/state/herdr-app/claude-forks.tsv`. The transcript hook (`hooks/herdr-transcript.sh`)
  sets the terminal label `claude.forked_from=<parent>`, but only on the fork's first start, where
  `HERDR_FORK_SESSION` matches the session. A fork resumed later (`fork.open`, KoalaVim restart)
  runs without those env vars and gets no label. Nothing removes the label either: `/clear` in a
  fork keeps it.
- Tree sidebar: `render/cards.js` `agentRow` draws the row head (number, status mark, name, detail,
  PR, controls). `withPeek` wraps the row in `render/peek-card.js` `peekCard`, with its open state on
  `this.hover` in `main.js`. The "+N more" card already nests agent cards on a second controller,
  `this.innerHover`, keeping the outer card open through a `"side"` part.
- `readLineage` already tails every linked transcript (`parsePeek`), but keeps only a label.
- Tab bar: `tab-status/main.js` picks each tab's lead pane (`leadOf`: the first pane running an
  agent) and draws its program icon. `glyphs.js` is a byte-identical copy of the sidebar's.

## Goals / Non-Goals

**Goals:**

- One source of truth, a terminal label, for "this terminal runs a fork". Both mods only read labels
  they already have.
- The nested card is the same agent card (one renderer), not a second design.

**Non-Goals:**

- Marking a fork's whole lineage depth (fork of a fork) differently.
- Nested cards deeper than one level.
- A fork mark for remote machines' agents. Their labels come through unchanged, so a remote fork is
  marked when its machine's hook set the label, but nested cards stay local-only, like hover-card
  transcript reads today.

## Decisions

### D1: The label is the source, and the hook keeps it right

On every `SessionStart`, the hook looks the session up as a child in `claude-forks.tsv`. If it is
listed, it sets `claude.forked_from=<parent>`. If it isn't, it sends `claude.forked_from=`, which
removes the label (`hc label` treats `key=` as a removal). The first-start path is unchanged: it
writes the row first, so the lookup finds it.

The alternative was to have each mod read `claude-forks.tsv` and match it against
`claude.transcript`. That means two mods parse the file and watch it for changes, and the tab bar
would need file reads it doesn't do today. The label costs one `grep` per session start.

### D2: The glyph and where it goes

The default glyph is nf-oct-repo_forked (`U+F402`), in the mod's glyph font (`glyph_font`), dim
color, 11 px in the sidebar. It goes after the name and before the detail in the sidebar, and after
the program icon in the tab bar (a codediff review icon replaces the program icon, and the mark
follows it the same way). The `fork_glyph` prop takes any string; `""` turns the mark off. The tab's
fork is its lead pane's terminal's label (`leadOf`), the same agent whose icon the tab shows.

Shared helper in `glyphs.js` (copied byte-identical to tab-status):
`forkOf(labels) → parent id | null` and `DEFAULT_FORK_GLYPH`.

### D3: Nested link cards reuse the agent card on `innerHover`

- Each lineage link becomes a hover trigger (key `link:<sessionId>`) on `this.innerHover`, the
  controller the "+N more" card uses. Both nestings can't be open together: the outer card is
  either `more:` or `agent:`. Hovering the nested card reports `"side"` to `this.hover` so the
  outer card stays open, as the "+N more" card does.
- **Running link** (a terminal whose `claude.transcript` ends in `<id>.jsonl`): the card is
  `peekCard`'s body for that agent, with data from `peekOf(agent, this.innerHover)`. `wantPeek`
  loads fresh facts.
- **Not running**: the same body with a stand-in agent `{ address: "session:<id>", status: null }`
  and the link's own transcript facts. The status pill reads "not running" in the dim color. The
  model, branch and folder come from the transcript when it has them.
- `readLineage` keeps each link's `parsePeek` result (`k.peek`), so the facts for a non-running
  card come from that read.
- A nested card gets `nested: true`. Its lineage links render and click (`fork.open`), but don't
  open a third card.
- The nested card is a `Popup` anchored to the link row (`left_center`), so it opens to the right
  of the outer card, as the inner cards of "+N more" do.

### D4: Tests

Pure parts get `bun test` coverage: `forkOf`, the `fork_glyph` prop parsing in both mods, and
`lineageOf` keeping `peek`. The hook's label logic gets a shell test with a temp
`claude-forks.tsv` and a stub `hc`. The UI is checked in the sandbox herdr-app
(`HC_SESSION=herdr-app-em`) with screenshots: a fork's row, a fork's tab, and a nested card for a
running link and for a not-running one.

## Risks / Trade-offs

- The nested card might land off screen when the sidebar sits on the right. The `Popup` anchor
  follows what the "+N more" inner cards do, so it has the same limits.
- A fork started before this change never had a `claude.forked_from` label. It gets one at its
  next session start, from the tsv lookup.
- One extra `grep` of `claude-forks.tsv` per session start. The file is a few lines per fork.
