# Proposal

## Why

A forked chat looks like any other agent: the sidebar and the tab bar don't say it is a fork, so
you have to hover an agent to find out. The hover card's fork links (`⑂ Forked from`,
`⑂ N forks`) show only a title, and you have to open a link to see what that chat is doing.

## What Changes

- A fork glyph marks a forked agent's row in the tree sidebar, after its name.
- The same glyph marks a tab in the tab bar (tab-status) when the tab's agent is a fork, after the
  program icon.
- A resumed fork keeps its mark. The transcript hook labels any session listed as a child in
  `claude-forks.tsv`, not only the fork's first start. A session that is not a fork (for example
  after `/clear` in a fork) drops the label.
- Hovering a fork link in an agent's hover card opens a second hover card for that chat beside the
  first one, the same card an agent row shows. A running chat shows its live agent card. A chat
  with no running terminal shows its title, last prompt, last reply and recap from its transcript,
  marked "not running". Clicking the link still focuses or resumes the chat, as now.
- A `fork_glyph` prop in both mods sets the glyph; an empty string turns the mark off.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `herdr-chat-fork`: adds the fork marks on the sidebar row and the tab, and the nested hover card
  on the lineage links. Depends on `herdr-app-fork-chats`, which introduces this capability; archive
  that change first.

## Impact

- `packages/herdr/herdr-app/hooks/herdr-transcript.sh`: labels resumed forks from
  `claude-forks.tsv`, and removes a stale `claude.forked_from`.
- `mods/tree-sidebar`: `glyphs.js` (fork helper), `props.js` (`fork_glyph`), `render/cards.js` (row
  mark), `render/peek-card.js` and `main.js` (nested link cards), `lineage.js` (keeps each link's
  transcript facts), and the README.
- `mods/tab-status`: `glyphs.js` (byte-identical copy), `main.js` (tab mark), `status.js` (prop),
  and the README.
