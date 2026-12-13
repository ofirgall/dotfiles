# Preview for the fzf Tab completion in config.nu (zsh-conf/fzf-tab-preview.zsh): a dir's listing, or a
# file's mtime, size and first lines. Run by fzf as `nu -n <this file> {1}`.
def main [candidate: string] {
    let p = ($candidate | str trim -c '`' | path expand)
    match ($p | path type) {
        dir => { ^eza -la --color=always --icons --time-style=long-iso $p }
        file => {
            let m = (ls -l $p | first)
            print $"($p)\nmodified: ($m.modified | format date '%F %T')\nsize: ($m.size)\n"
            ^bat --color=always --style=plain --line-range=:50 $p
        }
        _ => { }
    }
}
