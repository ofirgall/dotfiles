# Proposal

## Why

In herdr-app, trying a second direction from the middle of a Claude chat means opening a terminal, finding the session id and typing `claude --resume <id> --fork-session` by hand. Afterwards nothing tells you which chat a fork came from, or which forks a chat has. Claude Code records no fork lineage: forked transcripts carry no parent marker. So herdr-app has to record it, and has to give forking a menu item, a key and a skill an agent can call.

## What Changes

- **Fork from the menu and keys.** The agent right-click menu (term-menu, for agent rows and panes) gets "Fork chat", which opens a new tab in the parent's space, and "Fork chat → split", which splits beside the parent. `ctrl-b f` forks to a tab and `ctrl-b shift-f` to a split. Both fork the focused agent.
- **How a fork is launched.** A fork runs `claude --resume <parent> --fork-session --session-id <new uuid>` in the parent's folder. It is launched the way the parent runs, KoalaVim sidekick (`kv --ai --`) or bare, like the resume mod does. The fork's tab or pane is named after its parent, with a `⑂` mark.
- **Lineage is recorded.** The fork starts with `HERDR_FORKED_FROM=<parent session id>` in its environment. On `SessionStart`, `hooks/herdr-transcript.sh` writes `child⇥parent⇥epoch-ms` to `~/.local/state/herdr-app/claude-forks.tsv` and sets the hc label `claude.forked_from` on the fork's terminal.
- **The agent hover card shows lineage.**
  - A fork's card shows "⑂ forked from ‹parent title›". Clicking it focuses the parent if a terminal runs it. Otherwise it opens a space in the parent's folder, resumes the parent there and focuses it (resume's `plan()`).
  - A parent's card lists "⑂ N forks", one row per fork. Each row works the same way as the link above.
- **The `fork-msg` agent skill.** `/fork-msg <message>` forks the calling agent's own chat into a new tab in its space, with `<message>` as the fork's first message. The skill runs a small `herdr-fork` script, which:
  1. finds the session id through `HC_TERMINAL_ID` and its `claude.transcript` label;
  2. calls `herdr-app do tab.new`.

  The skill text tells a forked chat that it is the fork, so it does not act on the copied `/fork-msg` again. The skill ships inside the herdr-app package (`packages/herdr/herdr-app/skill/fork-msg`). It uses dots' upcoming additive `[[skills]]` section, a separate dotrobot change.

## Capabilities

### New Capabilities
- `herdr-chat-fork`: forking Claude chats in herdr-app. Covers the menu items, keys, the fork launch, lineage recording, the lineage on the agent hover card, and the `fork-msg` skill.

### Modified Capabilities
<!-- none: the tree-sidebar, term-menu and resume mods have no spec yet -->

## Impact

- `packages/herdr/herdr-app/mods/`:
  - a new `fork` mod: command handlers for menu, keys and skill, and the pure fork-plan model with its tests;
  - `term-menu/main.js`: menu items;
  - `tree-sidebar`: the lineage section on the peek card, reading `claude-forks.tsv`;
  - `resume/model.js`: `plan()` reused, perhaps moved to a shared copy.
- `packages/herdr/herdr-app/hooks/herdr-transcript.sh`: the lineage row and label.
- `packages/herdr/herdr-app/keys.json`: `ctrl-b f`, `ctrl-b shift-f`.
- `packages/herdr/herdr-app/package.toml`: the new mod, `bin/herdr-fork`, and the `fork-msg` skill.
- New `packages/herdr/herdr-app/bin/herdr-fork` and `packages/herdr/herdr-app/skill/fork-msg/SKILL.md`.
- Depends on the dotrobot `[[skills]]` change (another session is proposing it). Until that lands, the skill is linked as a `[[files]]` entry into `~/.claude/skills/fork-msg`, marked with a `TODO(dots-migration)`.
- Claude only. Codex and pi forks are out of scope.

## Where the model code lives

The pure model code of this change (the parsing, planning and bookkeeping that used to sit in this mod's `model.js` and sibling files) now lives in `@herdr/agent-model`, the `shared/agent-model/` package of herdr-app. The mods carry a vendored copy in their `agent-model/` folder (`bun scripts/agent-model.ts vendor <mod-dir>` in herdr-app). Model edits are made in herdr-app and re-vendored, never in the vendored copy; what stays in the mod is its view code, click handling and glue. See the herdr-app change `shared-agent-model`.
