# Nushell config (Windows): the herdr-app shell. Ports zsh-conf + my-zsh-conf (via their pwsh-conf Windows
# versions where those differ). Nushell's own cp/mv/rm/mkdir/touch are uutils-based, so they behave like Unix.
# Not ported, Linux/tmux only: tmux helpers, OMZ sudo/tmux plugins, asdf, wayland, nv-10/lz, envctl aliases.
# Not possible in reedline: autopair, two-key chords (^X^E is ctrl+o here), fzf-tab (carapace + the menu instead).
# Machine-local files (secrets, extra utils): put them in the user autoload dir, $nu.user-autoload-dirs.

# ---------------------------
#   Variables (my-zsh-conf/vars.zsh)
# ---------------------------
$env.JIRA_URL = "https://getdrift.atlassian.net"
$env.VIM_MODE = ($env.VIM_MODE? | default "1")
$env.CD_TO_GIT_DEFAULT_DIR = ($nu.home-dir | path join workspace work)
$env.VREC_ENV_NAME = "ofir"

# ---------------------------
#   Settings
# ---------------------------
$env.config.show_banner = false
$env.config.edit_mode = if $env.VIM_MODE == "1" { 'vi' } else { 'emacs' }
$env.config.cursor_shape = { vi_insert: line, vi_normal: block, emacs: line }
$env.config.history.file_format = 'sqlite'
$env.config.history.max_size = 100_000
$env.config.completions.algorithm = 'fuzzy'
$env.config.buffer_editor = 'kv'

# ---------------------------
#   Env (zsh-conf/env.zsh, my-zsh-conf/env.zsh)
# ---------------------------
$env.FZF_DEFAULT_OPTS = '--height=40% --reverse'
$env.GOPATH = ($nu.home-dir | path join go)
$env.CARGO_NET_GIT_FETCH_WITH_CLI = "true"
$env.RIPGREP_CONFIG_PATH = ($nu.home-dir | path join .ripgreprc)
$env.EDITOR = 'kv'
$env.MANPAGER = 'kv +Man!'
$env.MANWIDTH = '999'
$env.NEOGIT = "true"
$env.KOALA_CODE_DIFF = "true"
$env.AWS_PROFILE = "dev"
$env.CARAPACE_BRIDGES = 'powershell'

# PATH: existing dirs only, no duplicates
def --env add-path [dir: string, --append] {
    let d = ($dir | path expand)
    if not ($d | path exists) or ($d in $env.PATH) { return }
    $env.PATH = if $append { $env.PATH | append $d } else { $env.PATH | prepend $d }
}
add-path ~/.local/bin
add-path ~/.cargo/bin
add-path ~/dotfiles_scripts/notify
add-path ~/agents-status/simple-wrappers
add-path --append ~/.npm-packages/bin
add-path --append ~/go/bin
add-path --append ~/.local/share/nvim/mason/bin
add-path --append ~/dotfiles_scripts/misc
add-path --append ~/dotfiles_scripts/inner
add-path --append ~/dotfiles_scripts/git
add-path --append ~/dotfiles_scripts/cursor

# ---------------------------
#   Tool init (starship prompt, zoxide z/zi, carapace completions)
# ---------------------------
# Generated once into the vendor autoload dir (sourced after this file); `nu-regen` after a tool upgrade.
const autoload = ($nu.data-dir | path join vendor autoload)
mkdir $autoload
let integrations = [
    [name gen];
    [starship {|| ^starship init nu }]
    [zoxide {|| ^zoxide init nushell }]
    [carapace {|| ^carapace _carapace nushell }]
]
for it in $integrations {
    let file = ($autoload | path join $"($it.name).nu")
    let installed = (which $it.name | is-not-empty)
    if $installed and not ($file | path exists) {
        do $it.gen | save -f $file
    } else if (not $installed) and ($file | path exists) {
        rm $file
    }
}
def nu-regen [] {
    for name in [starship zoxide carapace] { rm -f ($autoload | path join $"($name).nu") }
    print "Restart nu to regenerate the init scripts."
}

# ---------------------------
#   Keybindings (zsh-conf/binds.zsh, my-zsh-conf/binds.zsh, fzf plugins)
# ---------------------------
const all_modes = [emacs vi_insert vi_normal]
$env.config.keybindings ++= [
    # ctrl+space: accept the autosuggestion (history hint)
    { name: accept_hint, modifier: control, keycode: space, mode: [emacs vi_insert],
      event: { send: historyhintcomplete } }
    # alt+;: accept one word of it
    { name: accept_hint_word, modifier: alt, keycode: "char_;", mode: [emacs vi_insert],
      event: { send: historyhintwordcomplete } }
    # ctrl+r: fzf history search (zsh-fzf-history-search)
    { name: fzf_history, modifier: control, keycode: char_r, mode: $all_modes,
      event: { send: executehostcommand, cmd: r#'
        let sel = (history | get command | reverse | uniq | str join (char nl) | ^fzf --height=10 --reverse --scheme=history | str trim)
        if $sel != "" { commandline edit --replace $sel }'# } }
    # ctrl+t: fzf over files, inserted at the cursor
    { name: fzf_files, modifier: control, keycode: char_t, mode: $all_modes,
      event: { send: executehostcommand,
               cmd: r#'commandline edit --insert (^fd --type f --hidden --exclude .git | ^fzf | str trim)'# } }
    # ctrl+o: edit the command line in $EDITOR (zsh ^X^E)
    { name: edit_in_editor, modifier: control, keycode: char_o, mode: $all_modes, event: { send: openeditor } }
    # tab: fzf completion (fzf-tab, PSFzf); shift+tab: nu's own completion menu
    { name: fzf_tab, modifier: none, keycode: tab, mode: [emacs vi_insert],
      event: { send: executehostcommand, cmd: '_fzf_tab' } }
    { name: native_completion, modifier: shift, keycode: backtab, mode: [emacs vi_insert],
      event: { until: [{ send: menu, name: completion_menu }, { send: menuprevious }] } }
]

# ---------------------------
#   fzf Tab completion (zsh fzf-tab / pwsh PSFzf)
# ---------------------------
# Candidates: carapace for external commands (aliases expanded first, so `gco <tab>` lists branches), nu's
# signatures for its own commands' flags, command names in the command position, else paths, newest first.
# fzf: case-insensitive, ctrl-n/ctrl-p toggle, ctrl-a toggle all, `\` accepts a dir and completes inside it.
const fzf_tab_preview_script = ($nu.default-config-dir | path join fzf-tab-preview.nu)

def _fzf_tab_paths [prefix: string] {
    let cut = ([($prefix | str index-of -e '/') ($prefix | str index-of -e '\')] | math max)
    let dir = if $cut >= 0 { $prefix | str substring 0..$cut } else { '' }
    let list_dir = if $dir == '' { '.' } else { $dir | path expand }
    if ($list_dir | path type) != dir { return [] }
    let sep = if ($prefix | str contains '/') and not ($prefix | str contains '\') { '/' } else { '\' }
    ls -a $list_dir | sort-by -r modified | each {|e|
        let is_dir = ($e.type == dir) or ($e.type == symlink and ($e.name | path type) == dir)
        { value: $"($dir)($e.name | path basename)(if $is_dir { $sep } else { '' })", desc: '', file: true }
    }
}

def --env _fzf_tab_commands [] {
    if ($env._FZF_TAB_EXES? | is-empty) {
        let ext = '(?i)\.(exe|cmd|bat|ps1)$'
        $env._FZF_TAB_EXES = ($env.PATH | uniq | where {|d| ($d | path type) == dir } | each {|d|
            try { ls $d | where type != dir | get name | path basename | where $it =~ $ext | str replace -r $ext '' } catch { [] }
        } | flatten | uniq)
    }
    scope commands | select name description | rename value desc
        | append (scope aliases | select name expansion | rename value desc)
        | append ($env._FZF_TAB_EXES | each {|n| { value: $n, desc: '' } })
        | uniq-by value | insert file false
}

def _fzf_tab_args [words: list<string>] {
    let prefix = ($words | last)
    let alias = (scope aliases | where name == $words.0)
    let ws = if ($alias | is-empty) { $words } else {
        $alias.0.expansion | split row -r '\s+' | where $it != '' | append ($words | skip 1)
    }
    let two = ($ws | first 2 | str join ' ')
    let own = (scope commands | where {|c| $c.type != external and ($c.name == $two or $c.name == $ws.0) }
        | sort-by -r {|c| $c.name | str length })
    if ($own | is-not-empty) {
        if not ($prefix | str starts-with '-') { return (_fzf_tab_paths $prefix) }
        return ($own.0.signatures | values | flatten | where parameter_type in [switch named]
            | each {|f| { value: $"--($f.parameter_name)", desc: ($f.description? | default ''), file: false } }
            | uniq-by value)
    }
    let ext = (try { ^carapace $ws.0 nushell ...$ws | from json } catch { [] })
    if ($ext | is-empty) { return (_fzf_tab_paths $prefix) }
    $ext | each {|c|
        let v = ($c.value | str trim --right)
        { value: $v, desc: ($c.description? | default ''), file: ($v =~ '[\\/]' and ($v | path expand | path exists)) }
    }
}

def --env _fzf_tab [] {
    let line = (commandline)
    let cur = (commandline get-cursor)
    let before = if $cur > 0 { $line | str substring -g 0..<$cur } else { '' }
    let after = ($line | str substring -g $cur..)
    let seg = ($before | split row -r '[|;({]' | last | str trim --left)
    let words = ($seg | split row -r '\s+' | where $it != '')
    let words = if $seg == '' or ($seg =~ '\s$') { $words | append '' } else { $words }
    let prefix = ($words | last)
    let cands = if ($words | length) == 1 and not ($prefix =~ '[\\/~]|^\.') {
        _fzf_tab_commands
    } else {
        _fzf_tab_args $words
    }
    if ($cands | is-empty) { return }

    let preview = if ($cands | any {|c| $c.file }) {
        [--preview $"nu -n \"($fzf_tab_preview_script)\" {1}" --preview-window 'right:50%:wrap']
    } else { [] }
    let fzf_args = [
        -i --multi --select-1 --exit-0 --ansi --height=40% --reverse --tiebreak=index
        --delimiter "\t" --accept-nth 1 --query $prefix --expect '\'
        --bind 'ctrl-n:toggle+down,ctrl-p:toggle+up,ctrl-a:toggle-all'
    ]
    let out = (try {
        $cands
        | each {|c| $"($c.value)\t(ansi dark_gray)($c.desc | str replace -a -r '[\t\r\n]+' ' ')(ansi reset)" }
        | str join (char nl)
        | ^fzf ...$fzf_args ...$preview
        | lines
    } catch { [] })
    if ($out | length) < 2 { return }
    let key = ($out | first)
    let picked = ($out | skip 1)

    let text = ($picked | each {|v| if $v =~ '\s' { $"`($v)`" } else { $v } } | str join ' ')
    let into_dir = ($picked | length) == 1 and ($picked.0 =~ '[\\/]$')
    let keep = ($before | str length -g) - ($prefix | str length -g)
    let head = if $keep > 0 { $before | str substring -g 0..<$keep } else { '' }
    let new_before = $"($head)($text)(if $into_dir or ($after | str starts-with ' ') { '' } else { ' ' })"
    commandline edit --replace $"($new_before)($after)"
    commandline set-cursor ($new_before | str length -g)
    if $key == '\' and $into_dir { _fzf_tab }
}

# ---------------------------
#   Helpers
# ---------------------------
def toclip [] { $in | str trim --right | ^clip.exe }
def win-notify [title: string, msg: string] {
    ^pwsh -NoProfile -File ($nu.home-dir | path join dotfiles_scripts notify windows_notify.ps1) $title $msg
}
def get_ticket [from?: string] {
    let re = '(?<t>[A-Z]+-[0-9]+)'
    if $from != null { return ($from | parse -r $re | get -o 0.t) }
    let branch = (do -i { ^git rev-parse --abbrev-ref HEAD } | complete | get stdout | str trim)
    $branch | parse -r $re | get -o 0.t | default ($env.PWD | parse -r $re | get -o 0.t)
}
def get_branch [] { ^git rev-parse --abbrev-ref HEAD | str trim }
def get_commit [] { ^git rev-parse HEAD | str trim }
def _git_default_branch [] {
    let main = (^git rev-parse --verify --quiet origin/main | complete)
    if $main.exit_code == 0 { "origin/main" } else { "origin/master" }
}

# ---------------------------
#   Aliases (zsh-conf/aliases.zsh)
# ---------------------------
def pwdc [] { $env.PWD | toclip }
def pwdcd [] { $"cd \"($env.PWD)\"" | toclip }
def cticket [] { get_ticket | toclip }
def ticket [t?: string] { start $"($env.JIRA_URL)/browse/($t | default (get_ticket))" }
alias jira = ticket
def cbranch [] { get_branch | toclip }
def ccmt [] { get_commit | toclip }
def p [...expr: string] { ^python -c $"print\(($expr | str join ' ')\)" }
def --env logs [t?: string] {
    let dir = ($nu.home-dir | path join logs (get_ticket $t))
    mkdir $dir
    cd $dir
}

alias ga = git add
alias gc = git commit
alias gcm = git commit -m
alias gcam = git commit -a -m
alias gco = git checkout
alias gf = git fetch
alias gl = git pull
alias gp = git push
alias gs = git status
alias gst = git status
alias gcp = git cherry-pick
alias gcpa = git cherry-pick --abort
alias gcpc = git cherry-pick --continue
alias ghist = git hist
alias gdiff = git diff
alias gshow = git show
alias grim = git rebase -i origin/master
def --env groot [] { cd (^git rev-parse --show-toplevel | str trim) }

def gh-notify [run?: string] {
    if $run == null { print "Usage: gh-notify <run_url_or_id>"; return }
    let id = ($run | parse -r 'runs/(?<id>\d+)' | get -o 0.id | default $run)
    let repo = ($run | parse -r 'github\.com/(?<r>[^/]+/[^/]+)' | get -o 0.r)
    let flag = if $repo == null { [] } else { [--repo $repo] }
    try { ^gh run watch $id ...$flag } catch { return }
    if $env.LAST_EXIT_CODE == 0 { win-notify "GitHub Actions" "Run is done!" }
}
def gh-notify-pr [pr_url?: string] {
    let repo = if $pr_url == null { null } else { $pr_url | parse -r 'github\.com/(?<r>[^/]+/[^/]+)' | get -o 0.r }
    let pr = if $pr_url == null {
        do -i { ^gh pr view --json number --jq .number } | complete | get stdout | str trim
    } else {
        $pr_url | parse -r 'pull/(?<n>\d+)' | get -o 0.n | default $pr_url
    }
    if $pr == "" { print "No open PR found for the current branch."; return }
    let flag = if $repo == null { [] } else { [--repo $repo] }
    print $"Watching all checks for PR #($pr)..."
    let ok = (try { ^gh pr checks $pr ...$flag --watch; $env.LAST_EXIT_CODE == 0 } catch { false })
    win-notify "GitHub Actions" (if $ok { $"All checks passed for PR #($pr)!" } else { $"Some checks failed for PR #($pr)" })
}

# ---------------------------
#   Personal aliases (my-zsh-conf/aliases.zsh)
# ---------------------------
alias v = kv
alias nv = kv
alias h = herdr
alias cat = bat
alias l = ls -l
alias ll = ls -la
def llm [...paths] { ls -la ...$paths | sort-by modified }
def br [...args] { ^broot --conf ($nu.home-dir | path join .brootrc.toml) ...$args }
def btmf [...args] { ^btm -C ($nu.home-dir | path join dotfiles dotfiles bottom bottom-full.toml) ...$args }
def notify [] { win-notify "done" "done" }
alias cls = clear

# cd shortcuts
def --env cdd [] { cd ~/dotfiles }
def --env cdn [] { cd ~/dotfiles/editors/KoalaConfig }
def --env cdz [] { cd $nu.default-config-dir }
def --env cdh [] { cd ($env.APPDATA | path join herdr plugins github) }
def --env plans [] { cd ~/.cursor/plans }
alias cdr = groot
alias gr = groot
def --env up [n: int = 1] { cd (1..$n | each { '..' } | path join) }
def --env pg [] { cd ~/playgrounds; ^kv }

# cd-to-git: fzf over the git repos under a dir (default $CD_TO_GIT_DEFAULT_DIR)
def --env cg [dir?: string] {
    let root = ($dir | default $env.CD_TO_GIT_DEFAULT_DIR | path expand)
    let repo = (^fd --hidden --no-ignore --prune --type d --glob .git $root
        | lines | each { str replace -r '[\\/]+$' '' | path dirname | str replace -a "/" (char psep) }
        | str join (char nl) | ^fzf --reverse --height=40% | str trim)
    if $repo != "" { cd $repo }
}
def --env cgp [] { cg ~/workspace/personal }
def --env cgw [] { cg ~/worktrees }
def --env cgnp [] { cg $"~/.local/share/kvim-envs/($env.KV_ENV? | default main)/lazy" }
def --env cgk [] {
    let envs = ($nu.home-dir | path join .local share kvim-envs)
    let dir = (ls $envs | where type == dir | get name | path basename | str join (char nl) | ^fzf --reverse --height=30% | str trim)
    if $dir != "" { cg ($envs | path join $dir lazy) }
}
def --env cgg [] { cg ~/go }
def --env cgK [] { cg ~/workspace/kernels }

# kv (KoalaVim)
def --wrapped ai [...args] { ^kv --ai -- ...$args }
def --wrapped g [...args] { ^kv --git -- ...$args }
def --wrapped gt [...args] { ^kv --tree -- ...$args }
def --wrapped gd [...args] { ^kv --git-diff -- ...$args }
alias ghs = gt
def gdm [] { ^kv --git-diff -- (^git merge-base HEAD (_git_default_branch) | str trim) }
def ldm [] { ^lazydiff diff (^git merge-base HEAD (_git_default_branch) | str trim) }
def --wrapped nvlog [...args] { with-env { NVLOG: "1" } { ^kv ...$args } }
def tmp [ft?: string] {
    let f = (mktemp -t scratch.XXXX)
    ^kv $f $"+set ft=($ft | default '')"
    $f
}

# git / GitHub
alias gshowp = git show-patch
alias cb = cbranch
alias gpcr = gh pr create
alias gpv = gh pr view --web
def gpc [] { ^gh pr view --json url --jq .url | toclip }
alias gpar = gh pr edit --add-reviewer
alias ghd = gh dash
def gh_select_account [] {
    let users = (^gh auth status | complete | get stdout | parse -r 'account (?<u>\S+)' | get u)
    if ($users | length) <= 1 { return }
    let sel = ($users | str join (char nl) | ^fzf --prompt 'GitHub account> ' --height=40% --reverse | str trim)
    if $sel == "" { error make { msg: "No selection" } }
    ^gh auth switch -u $sel
}
def gfork [] {
    let prev = (do -i { ^gh api user --jq .login } | complete | get stdout | str trim)
    gh_select_account
    ^git remote rename origin upstream
    ^gh repo fork --remote --remote-name origin
    let branch = (^git branch --show-current | str trim)
    ^git config remote.pushDefault origin
    ^git push --set-upstream origin $branch
    ^git branch $"--set-upstream-to=origin/($branch)"
    ^git config $"branch.($branch).pushremote" origin
    if $prev != "" { ^gh auth switch -u $prev }
}
def --wrapped ssh [...args] { with-env { TERM: xterm-256color } { ^ssh ...$args } }

# ez (workspaces): `ez init-shell` has no nushell flavour, so this ports its pwsh wrapper. ez's post commands
# are PowerShell: they run in pwsh, so only the cd-file's directory change reaches this shell.
def --env --wrapped ez [...args] {
    let bin = (which -a ez | where type == external | get 0.path)
    let cd_file = (mktemp -t ez-cd.XXXXXX)
    let post = (mktemp -t ez-post.XXXXXX)
    mut extra = []
    loop {
        ^$bin ...$args ...$extra $"--cd-file=($cd_file)" $"--post-cmd-file=($post)"
        $extra = []
        let cmds = (open --raw $post)
        if ($cmds | str trim) != "" {
            let relaunch = ($cmds | lines | any {|l| $l == '#EZ_RELAUNCH' })
            ^pwsh -NoProfile -Command $cmds
            "" | save -f $post
            if $relaunch {
                let r = (open --raw $cd_file | str trim)
                if $r != "" { $extra = [--repo $r] }
                "" | save -f $cd_file
                continue
            }
        }
        break
    }
    let dest = (open --raw $cd_file | str trim | str replace -r '^\\\\\?\\' '')
    rm -f $cd_file $post
    if $dest != "" { cd ($dest | str replace -a "/" (char psep) | path expand) }
}
def --env --wrapped del [...args] { ez session delete ...$args }
def --env --wrapped new [...args] { ez session new ...$args }
def --env --wrapped note [...args] { ez session note open ...$args }
def --env --wrapped Note [...args] { ez session note cd ...$args }
def --env --wrapped ezp [...args] { ez --workspace ~/workspace/personal ...$args }
def --env --wrapped ezw [...args] { ez --workspace ~/workspace/work ...$args }
# cdw: in herdr-app, the cwd's worktree, else the space's folder
def --env cdw [] { ez cd-to-session }

def --env notes [] {
    let dir = ($nu.home-dir | path join notes ($env.PWD | path basename))
    mkdir $dir
    cd $dir
}
# venv: activate ./.venv (or the cwd as a venv) for this shell
def --env venv [] {
    let root = if ('.venv' | path exists) { '.venv' | path expand } else { '.' | path expand }
    $env.VIRTUAL_ENV = $root
    add-path ($root | path join Scripts)
}

# yazi, cd to its last directory on exit
def --env y [...args] {
    let tmp = (mktemp -t "yazi-cwd.XXXXXX")
    ^yazi ...$args --cwd-file $tmp
    let cwd = (open $tmp | str trim)
    if $cwd != "" and $cwd != $env.PWD { cd $cwd }
    rm -fp $tmp
}
alias c = y
