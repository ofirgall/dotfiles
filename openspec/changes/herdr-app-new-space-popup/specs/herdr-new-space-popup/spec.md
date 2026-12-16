# Spec Delta

## Purpose

Lets a person make a new space in herdr-app from one friendly dialog, opened by the sidebar's `+` controls, that offers what a space can start with (an agent or a terminal, a project, a new branch, a first message, a machine) with the mouse alone and with defaults that make a single click enough.

## ADDED Requirements

### Requirement: The sidebar's `+` controls open the dialog
The `+` in the sidebar's top row, the `+` on each machine header, and the "New space there" row of a machine with no spaces SHALL open the New space dialog instead of creating a space at once. A machine's `+` and its "New space there" row SHALL open it with that machine selected; the top `+` SHALL select the shown space's machine. The new-space keys and the collapsed rail's `+` SHALL keep creating a space at once, and the tab bar's `+` SHALL be unchanged.

#### Scenario: The top `+`
- **WHEN** the user clicks the `+` in the sidebar's top row
- **THEN** the New space dialog opens centered over the window, and no space is created yet

#### Scenario: A remote machine's `+`
- **WHEN** the user clicks `+` on the header of machine "devbox"
- **THEN** the dialog opens with "devbox" selected

#### Scenario: A machine with no spaces
- **WHEN** machine "devbox" has no spaces and the user clicks its "New space there" row
- **THEN** the dialog opens with "devbox" selected

#### Scenario: The key stays instant
- **WHEN** the user presses `cmd-n`
- **THEN** a space is created at once and the dialog does not open

### Requirement: Defaults reproduce the plain new space
On open, the dialog SHALL have the default agent, the focused terminal's folder (the machine's home when there is none) and no branch selected, and its Create button SHALL be enabled. On this computer with `on_new_space` set, creating without changing anything SHALL give the same space a plain `space.new` gives: no program asked, so `on_new_space` runs.

#### Scenario: Open and create
- **WHEN** `on_new_space` is `ai`, the focused terminal is in `~/dotfiles`, and the user opens the dialog and clicks Create space
- **THEN** a space is created in `~/dotfiles` on this computer whose first terminal runs `ai`, and the dialog closes

### Requirement: Choosing what runs
The dialog SHALL offer what runs as selectable tiles: the default agent first, a plain terminal, and every other agent installed on the selected machine, each with its name and icon from the app's program table. The default agent SHALL be `on_new_space` on this computer when it is set, and otherwise the first installed agent. Agents that are not installed SHALL NOT be offered. Choosing Terminal SHALL give a plain shell even when `on_new_space` is set.

#### Scenario: An installed agent
- **WHEN** Codex is installed and the user picks the Codex tile and creates
- **THEN** the new space's first terminal runs Codex

#### Scenario: No `on_new_space`
- **WHEN** `on_new_space` is not set and Claude Code is the first installed agent
- **THEN** the Claude Code tile is first, marked as the default, and selected

#### Scenario: Terminal
- **WHEN** `on_new_space` is `ai` and the user picks Terminal and creates
- **THEN** the new space's first terminal is a plain shell

#### Scenario: The installed check fails
- **WHEN** the installed agents cannot be checked
- **THEN** the dialog offers the default and Terminal, says that agents could not be checked, and can still create

### Requirement: Choosing where
The dialog SHALL list projects as cards: the focused terminal's folder first, then the projects ez knows on the selected machine, then the folders of open and recently closed spaces that ez does not know, without duplicates. Each card SHALL show the project's name, its path, and its branch when it is a git repository. A search field SHALL filter the cards by name and path, and SHALL accept a typed or pasted folder that exists. On this computer the dialog SHALL offer the system folder picker.

#### Scenario: Pick a project
- **WHEN** the user clicks the card "herdr-app" and then Create space
- **THEN** the space is created in that project's folder

#### Scenario: Search
- **WHEN** the user types "herd"
- **THEN** only projects whose name or path matches are listed, and the first is selected

#### Scenario: A pasted folder
- **WHEN** the user pastes `/tmp/scratch`, a folder that exists
- **THEN** a card "Use this folder" for it is listed first and selected

#### Scenario: Browse
- **WHEN** the user clicks Browse… and chooses a folder in the system picker
- **THEN** that folder becomes the first card and is selected

### Requirement: One click on a project starts a space
Each project card SHALL have a Start control that creates the space in that project at once with the currently selected tile. Double-clicking a card SHALL do the same.

#### Scenario: Start from a card
- **WHEN** the dialog is open with its defaults and the user clicks Start on the card "atlas"
- **THEN** a space is created in the atlas folder running the default agent, and the dialog closes

### Requirement: A new branch
When the selected project is a git repository, the dialog SHALL offer to work on a new branch, with a branch field and the repository's existing branches as choices. Creating with a new branch SHALL make an ez session and worktree for it and a space on that worktree. The option SHALL NOT be shown for a folder that is not a git repository. A branch name git would refuse SHALL be marked and SHALL disable Create.

#### Scenario: New branch
- **WHEN** the project is dotfiles, the user turns on "Work on a new branch", types `try-popup`, and creates
- **THEN** an ez session `try-popup` and its worktree are made, and a space opens on it, nested under dotfiles in the sidebar

#### Scenario: Not a repository
- **WHEN** the selected folder is not inside a git repository
- **THEN** the branch option is not shown

#### Scenario: A repository ez does not know
- **WHEN** the selected folder is a git repository ez has not registered, and the user creates with a new branch
- **THEN** the repository is registered with ez without asking and the branch is made as for a known one; if registering fails, the worktree dialog makes the branch with git

### Requirement: A branch that already has a checkout
Creating with a branch that a space already shows SHALL select that space. Creating with a branch that has a checkout without a space SHALL open a space on that checkout. Neither SHALL make a second checkout.

#### Scenario: A branch that is already open
- **WHEN** the user picks the branch chip of a branch that a space already shows, and creates
- **THEN** that space is shown and nothing new is made

#### Scenario: A checkout without a space
- **WHEN** the user picks a branch whose worktree exists but no space shows it, and creates
- **THEN** a space opens on that worktree

### Requirement: A first message
The dialog SHALL offer an optional first message for the agent. It SHALL be enabled only when the chosen tile is an agent that can take one, and otherwise SHALL be disabled with the reason on hover. The default tile of `on_new_space` SHALL take one when `programs.json` declares that command line as an installed agent with a `run`; a first message then starts that `run` with the message, and no message keeps the plain `on_new_space` start.

#### Scenario: Message for an agent
- **WHEN** the user picks Claude Code, types "look at the login bug", and creates
- **THEN** the agent starts with that message as its first

#### Scenario: The default agent takes a message
- **WHEN** `on_new_space` is `ai`, `programs.json` declares an installed agent whose `run` is `ai`'s command, and the user types "look at the login bug" with the default tile and creates
- **THEN** the space's first terminal starts that agent with that message

#### Scenario: Terminal takes no message
- **WHEN** the user picks Terminal
- **THEN** the first-message box is disabled and its tooltip says why

### Requirement: Remote machines
When machines other than this computer are connected, the dialog SHALL show the machines as choices. With a remote machine selected, the dialog SHALL list that machine's installed agents and its projects, SHALL NOT offer the system folder picker, and SHALL create the space on that machine.

#### Scenario: Create on a remote machine
- **WHEN** the user selects "devbox", picks Claude Code and the project `api`, and creates
- **THEN** a space is created on devbox in that project's folder running Claude Code

#### Scenario: Only this computer
- **WHEN** no other machine is connected
- **THEN** no machine choice is shown

### Requirement: Mouse first, keys as a bonus
Every action in the dialog SHALL be possible with the mouse alone, through targets at least 32 px tall, and every control SHALL show a plain-language explanation on hover. Enter SHALL create, and Esc SHALL close the dialog without creating.

#### Scenario: No keyboard
- **WHEN** the user makes a space in a listed project with a chosen agent on a branch picked from the choices
- **THEN** they can do all of it by clicking

#### Scenario: Esc
- **WHEN** the dialog is open and the user presses Esc
- **THEN** the dialog closes and no space is created

### Requirement: Progress and errors stay in the dialog
While a branch is being made in the foreground the dialog SHALL show that it is working and SHALL NOT accept a second create. If creating fails before a space is asked for, the dialog SHALL stay open with the person's choices kept and show the reason.

#### Scenario: A branch ez refuses
- **WHEN** ez fails to make the branch's session
- **THEN** the dialog stays open, shows ez's error in a sentence, and Create can be clicked again

### Requirement: Links to other ways of starting
The dialog SHALL link to resuming a past chat, opening an existing worktree, and adding a machine. Each SHALL close the dialog and open that existing dialog.

#### Scenario: Resume
- **WHEN** the user clicks "Resume a past chat…"
- **THEN** the dialog closes and the resume dialog opens

### Requirement: The dialog looks like the app
The dialog SHALL take its colors and font from the running theme and the sidebar's colors, so that selected items and the primary button use the sidebar's blues.

#### Scenario: Theme change
- **WHEN** the theme's colors change while the dialog is open
- **THEN** the dialog shows the new colors

### Requirement: The dialog works without ez
When ez is not installed on the selected machine, or does not answer a query, the dialog SHALL still open, list the focused folder and the folders of open and recently closed spaces, accept a typed folder and the folder picker, and create plain spaces. Loading the mod for a check SHALL NOT run ez or any other program.

#### Scenario: ez is missing
- **WHEN** ez is not installed and the user opens the dialog and clicks Create space
- **THEN** the space is created as with ez, and the project cards are the focused folder and the spaces' folders

#### Scenario: An older ez
- **WHEN** ez does not have the workspace or branch queries
- **THEN** search lists only known projects, and a new branch is made through the worktree dialog
