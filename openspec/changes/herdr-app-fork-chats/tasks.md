# Tasks

## 1. Spikes

- [x] 1.1 S1: run `claude --resume <sid> --fork-session --session-id <uuid> "msg"` in a scratch terminal; record in design.md whether "msg" is sent, the transcript is `<uuid>.jsonl` and SessionStart reports the new id (verify: notes added under D7)
- [x] 1.2 S2: fork a session mid-turn (a Bash call running) and resume the child; record what its history ends with and whether it follows a first message (verify: notes under D6)
- [x] 1.3 S3: add a throwaway command to a mod and run `herdr-app do <mod>.<cmd>:x`; record whether `nextCommand()` gets it, and pick D6's primary or fallback path (verify: D6 updated to one path)

## 2. Lineage recording

- [x] 2.1 `hooks/herdr-transcript.sh`: on SessionStart with `HERDR_FORKED_FROM` and session == `HERDR_FORK_SESSION`, append `child⇥parent⇥epoch-ms⇥child transcript⇥parent transcript` to `claude-forks.tsv` (once per child) and add `claude.forked_from=<parent>` to the label call (verify: run the hook with a sample payload and the env vars twice → one row, label set via `hc get`)
- [x] 2.2 Without `HERDR_FORKED_FROM`, or with a session other than `HERDR_FORK_SESSION`, the hook writes no fork row (verify: sample payloads → tsv unchanged)

## 3. Fork mod

- [x] 3.1 Create `mods/fork` (mod.json `place: none`, jsonconfig, gpui-kit.d.ts) and a zero-size block for it in `layouts/ofir.json`; link it in `package.toml` (verify: `herdr-app check ~/.config/herdr-app/mods/fork` clean)
- [x] 3.2 `fork/model.js` (pure): session id and config dir from a transcript path, the D2 fork argv and the D5 resume argv, request parsing (verify: `bun test` in fork/ covers `~/.claude` → `-u`, a swap dir → `CLAUDE_CONFIG_DIR=`, sidekick → `kv --ai --`, message as the last arg, no transcript → null)
- [x] 3.3 `fork/main.js`: serve `tab[:<terminal>]`, `split[:<terminal>]` and `open:<transcript>` from `nextCommand()`; launch with `tab.new {space, folder, name, argv}` or `pane.split {direction, pane, argv}`; show a notice when there is nothing to fork (verify: `herdr-app do fork.tab:<t>` forks a running Claude to a tab, `fork.split:<t>` to a split; a shell shows the notice)
- [x] 3.4 Read and delete `fork-requests/<terminal>.json` (`{message, session}`) and use its message and session id (verify: write a request file, run the command, the fork starts on the message with that session id)

## 4. Menu and keys

- [x] 4.1 term-menu "pane" items: "Fork chat" (`fork.tab:<terminal>`) and "Fork chat → split" (`fork.split:<terminal>`), only when the terminal has `claude.transcript` (verify: right-click a Claude row → both items; a shell pane → neither)
- [x] 4.2 keys.json: `ctrl-b f` → `fork.tab`, `ctrl-b shift-f` → `fork.split` (KEYBINDINGS.md has no herdr-app keys) (verify: both keys fork the focused agent)

## 5. Hover card lineage

- [x] 5.1 `tree-sidebar/lineage.js` (pure): parse the tsv into the parent and the forks (newest first) of a session id (verify: bun tests, including an empty file, malformed lines and a session that is both a fork and a parent)
- [x] 5.2 tree-sidebar `wantPeek`: also read `claude-forks.tsv` and each linked session's transcript tail for its title (short id fallback); mark running by terminal transcript labels (verify: bun test of the resolver over fixture terminals)
- [x] 5.3 `render/peek-card.js`: "⑂ forked from ‹title›" and "⑂ N forks" rows with a running dot; clicking runs `fork.open:<transcript>` (verify: screenshot of a fork card and a parent card; clicking a running link focuses it, clicking a closed one opens a space and resumes)
- [x] 5.4 Update tree-sidebar README with the lineage section (verify: README describes it)

## 6. fork-msg skill

- [x] 6.1 `bin/herdr-fork` (bash, `set -euo pipefail`): needs `HC_TERMINAL_ID`, gets the session through hc, picks the uuid, writes the request file, runs `herdr-app do fork.tab:<terminal>`, waits for and prints the new terminal; link it to `~/.local/bin` (verify: run it from a Claude terminal → a fork tab opens with the message)
- [x] 6.2 `skill/fork-msg/SKILL.md`: when and how to call `herdr-fork`, report and continue; the "you are the fork" rule; refuse outside herdr-app (verify: `/fork-msg do X` in a Claude agent opens a fork that works on X and does not fork again)
- [x] 6.3 Deploy the skill: `[[skills]]` once the dotrobot change lands, until then a `[[files]]` link to `~/.claude/skills/fork-msg` with `TODO(dots-migration): [[skills]]` (verify: `dots lint` and `dots plan` clean; `~/.claude/skills/fork-msg/SKILL.md` exists after `dots apply`)

## 7. End to end

- [ ] 7.1 Fork by menu, key and skill; restart the app; hover the fork and the parent; follow both links with the parent running and closed (verify: screenshot each card; lineage survives the restart)

## Workflow follow-up

- Archive after the dotrobot `[[skills]]` change lands and 6.3 is moved onto it.
