# Design

## Context

- **Agents and their sessions.** Agents in herdr-app are hc terminals. `hooks/herdr-transcript.sh`, a Claude hook, labels every Claude terminal with `claude.transcript`, the session's `.jsonl` path; the basename is the session id. On first `SessionStart` it also writes `session⇥sidekick|bare` to `~/.local/state/herdr-app/claude-sessions.tsv`.
- **Resume.** The resume mod (not reused here, see D2), `mods/resume/model.js` `plan()`, turns an `fr` session into either "focus the terminal that runs it" or "`space.new` in its folder with argv". Its argv carries the right launcher (`claude`, `cswap <account>`, `env -u CLAUDE_CONFIG_DIR claude`) and the kv sidekick wrap.
- **Menus.** term-menu draws the right-click menu for panes and for agent rows (tree-sidebar `agentMenu` opens it with `{tab: "pane", target: {pane, terminal}}`). Its items are `[label, command, args]`. A mod command takes the form `<mod>.<cmd>[:<value>]`, the way `tree-sidebar.move-detected:<tab>` does.
- **Hover card.** The agent hover card is `tree-sidebar/render/peek-card.js`. Its facts come from `peek.js` (`parsePeek`) over a tail of the transcript, read when the row is hovered.
- **App commands.** `herdr-app do <command>` runs app commands from a shell: `tab.new` takes `space, folder, name, argv, task, focus`, and `pane.split` takes `pane, argv, folder, env, labels, focus`.
- **Claude's fork flags.** Claude Code 2.1.348 has `--resume <id> --fork-session` and `--session-id <uuid>`. A forked transcript has no parent marker.

## Goals / Non-Goals

**Goals:**
- One fork path (the `fork` mod) shared by menu, keys and skill.
- Lineage that outlives terminals, readable by any mod.
- Lineage on the hover card, with links that reuse resume's focus-or-resume behavior.

**Non-Goals:**
- Codex, pi or other agents.
- Forking at an earlier message (rewind-then-fork). A fork is always from the session's latest saved state.
- A lineage tree view or graph. The card shows one level up (the parent) and one level down (the forks).
- Changes to Claude Code itself.

## Decisions

### D1. A `fork` mod owns launching
A new mod, `mods/fork`, has `place: none` and a zero-size block in the ofir layout, like popup. It serves `fork.tab[:<terminal>]` and `fork.split[:<terminal>]`. Without a terminal it forks the focused one. term-menu adds both items when the target terminal has a `claude.transcript` label. keys.json binds `ctrl-b f` → `fork.tab` and `ctrl-b shift-f` → `fork.split`.

The pure part goes in `fork/model.js` with bun tests: config dir, fork argv and resume argv.

*Alternative:* a fork item inside tree-sidebar. It was rejected because pane right-clicks and the skill also need it, and tree-sidebar is already 1.5k lines.

### D2. The fork argv comes from the parent's transcript path
The parent's `claude.transcript` label gives both the session id (basename) and the account: the Claude config dir is everything before `/projects/`. S1 showed the account matters. A terminal started through the app does not inherit the parent's `CLAUDE_CONFIG_DIR`, and Claude then answers "No conversation found".

The argv is:

`env <config> HERDR_FORKED_FROM=<parent> HERDR_FORKED_FROM_TRANSCRIPT=<path> HERDR_FORK_SESSION=<uuid> [kv --ai --] claude --resume <parent> --fork-session --session-id <uuid> [message]`

- **Inherited env.** The fork takes the parent's environment: the foreground process of the parent's terminal, read with `ps -wwE` on macOS or `/proc/<pid>/environ` on Linux. So `AWS_PROFILE`, `GOPATH` and friends carry over. Some variables are left out:
  - `HC_*` and `OSC7577_TOKEN`: they name the parent's terminal, so the fork would relabel the parent and send notes to it;
  - `NVIM*`, `SIDEKICK_NVIM`, `MYVIMRC` and `VIMRUNTIME`: the parent's KoalaVim server;
  - `CLAUDECODE`, `CLAUDE_CODE_*` and `CLAUDE_PID`: session internals;
  - `PWD`, `OLDPWD`, `SHLVL`, `_`, `TERM*` and `COLORTERM`: shell and terminal state;
  - `CLAUDE_CONFIG_DIR`, which comes from the transcript (next point).

  When the env can't be read, the fork gets the app's environment, as a resumed chat does.
- `<config>` is `-u CLAUDE_CONFIG_DIR` for `~/.claude`, so Claude keeps its default keychain entry. Any other dir gives `CLAUDE_CONFIG_DIR=<dir>`.
- `kv --ai --` wraps the command when the parent's session is a sidekick one, from `claude-sessions.tsv` (default sidekick, as resume). The `env …` goes **inside** the wrap (`kv --ai -- env … claude …`). kv's sidekick starts Claude in a separate hc terminal (the proxy) from the command alone, so variables set around `kv` never reach Claude. A sidekick fork failed with "No conversation found" until this was fixed.
- The message is Claude's positional prompt. S1: it is sent at start, with no typing delay.
- The folder is where the session can be found. Claude looks a session up only in the project of the folder it starts in, and `claude.cwd` follows the chat's `cd`s (a fork launched from a subfolder said "No conversation found"). So the mod walks up from `claude.cwd`, the foreground cwd and the terminal cwd to the folder whose encoded name (non-alphanumerics → `-`) is the transcript's project folder. Resuming from a link does the same from the transcript's last `cwd`.
- A tab starts named `‹parent tab› ⑂`, but auto-rename names it after Claude's title (copied from the parent), so the lineage shows on the hover card rather than in the tab name.

`fr` is not used. It cannot look a session up by id, and a brand-new session is not indexed yet. `resume/plan()` is not copied.

### D3. Lineage lives in `claude-forks.tsv`, written by the hook
On `SessionStart`, when `HERDR_FORKED_FROM` is set **and** the session id equals `HERDR_FORK_SESSION`, `hooks/herdr-transcript.sh`:
- appends `child⇥parent⇥epoch-ms⇥child transcript⇥parent transcript` to `~/.local/state/herdr-app/claude-forks.tsv` (once per child);
- adds `claude.forked_from=<parent>` to its label call.

The `HERDR_FORK_SESSION` check matters because the env vars are inherited. A `/clear` in the fork, or a `claude` started from the fork's shell, must not be recorded as a fork. Rows carry both transcript paths, so a link can resume either chat with the right account and without searching.

*Alternatives:*
- Labels only: lost once the terminal goes.
- A marker in Claude's transcript: this edits Claude's own files.
- An app shared doc: lost when the core is reset.

### D4. The hover card reads lineage on hover
tree-sidebar's `wantPeek` also reads `claude-forks.tsv` (`readTextFile`; one short line per fork). The pure `tree-sidebar/lineage.js` finds the hovered session's parent row and fork rows (newest first, at most 8).

Each linked session's title comes from its transcript tail (`tailCommand` + `parsePeek`), falling back to a short id. "Running" means a terminal's `claude.transcript` basename is `<id>.jsonl`.

The card gets a "Lineage" section above the divider. Clicking a link runs `fork.open:<transcript path>`.

### D5. The fork mod opens a linked chat
`fork.open:<transcript>` focuses the terminal that runs the session (`agent.focus`). Otherwise it resumes it with `tab.new {space, folder, argv}` in the first local space with a pane in that folder (else under it, else above it but not home: `model.js` `spaceFor`; panes name their tab, so a space's panes are its tabs'), and with `space.new {folder, argv}` when no space matches:
- **folder:** the session's last `cwd` (transcript tail), home when that folder is gone;
- **argv:** the D2 launcher with `--resume <id>` and no fork flags.

tree-sidebar only draws and dispatches. Every launch lives in the fork mod.

### D6. The `fork-msg` skill runs `herdr-fork`
`skill/fork-msg/SKILL.md`:
- tells the agent to run `herdr-fork "<message>"` with the user's text exactly as written, then report the terminal it prints and carry on;
- states that a chat whose history ends with a `/fork-msg` call marked interrupted is the fork. Such a chat does its first message and does not fork again.

`bin/herdr-fork`, in bash:
1. Requires `HC_TERMINAL_ID`, `herdr-app` and `CLAUDE_CODE_SESSION_ID`.
2. Finds its own transcript at `$CLAUDE_CONFIG_DIR/projects/*/<session>.jsonl`. It does not use the terminal's label, because a `claude` started from the chat's shell inherits `HC_TERMINAL_ID` and relabels the terminal (seen while testing).
3. Picks the fork's uuid and writes `{message, session, transcript}` to `~/.local/state/herdr-app/fork-requests/<terminal>.json`.
4. Runs `herdr-app do fork.tab:<terminal>`. S3: `herdr-app do` reaches a mod's `nextCommand()`.
5. Waits up to 20 s for a new terminal whose `claude.transcript` ends in `<uuid>.jsonl`, and prints it. It waits on the label, not the file, because a fork with no message writes no transcript until its first prompt.

The fork mod reads the request file and deletes it with `rm`, because `fs/promises` `unlink` never settles in a mod. The request's transcript takes precedence over the terminal's label. Only a request for the calling terminal is used, and it is used once.

The skill ships through dots' `[[skills]]` (dotrobot change). Until that lands it is a `[[files]]` link to `~/.claude/skills/fork-msg`, with a `TODO(dots-migration): [[skills]]` comment.

## Spike results

- **S1 ✓.** With the right `CLAUDE_CONFIG_DIR`, `claude --resume P --fork-session --session-id U "msg"`:
  - starts interactively and sends "msg";
  - writes `U.jsonl`;
  - its SessionStart hook labels the terminal with it.

  Without the config dir: "No conversation found". The folder trust dialog shows only for untrusted folders.
- **S2 ✓.** A fork made while the parent's Bash call is running shows that call as `[Tool call interrupted …]`, then follows its first message.
- **S3 ✓.** `herdr-app do tree-sidebar.toggle-subagents` returns `{ok:true}`, so mod commands are reachable from a shell. An unknown one exits 1.

## Risks / Trade-offs

- **Fork from a stale state.** `--fork-session` copies the transcript as saved. A turn still streaming is cut at its last saved entry. → The menu fork is a deliberate action, and the card shows the parent's last reply.
- **Account mismatch:** forking under the wrong config dir fails with "No conversation found" (S1). → D2 takes the config dir from the parent's transcript path. A failure leaves the tab open, showing Claude's error.
- **The tsv grows forever.** It is one short line per fork and is only parsed when its mtime changes. Pruning is out of scope.
- **The skill acts on the user's machine.** It only ever forks the calling agent's own chat into its own space, and takes no other target.
- **Resuming from another folder.** A fork launched in `claude.cwd` (a worktree) relies on Claude finding the session by id there. → It is the same folder the parent's transcript was relocated to.
