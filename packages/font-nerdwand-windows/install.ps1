$ErrorActionPreference = 'Stop'
. "$env:DOTS_LIB/fonts.ps1"

# Nerdwand Mono is patched locally with single-cell icons using Nordwand's nerd font script
# (the patched font is not attached to releases).
$NordwandVersion = '1.4.0'
# The TTFs are built from source at the same commit as font-nerdwand-lyth, so italics can use plain e, k, v, w, x.
$NordwandRev = '6a58cb2c1cbc6a502a7a3df5dd37743bcced6e1c'
# The 1.4.0 patch script crashes on glyphs added by the patcher, fixed later.
$NordwandScriptVersion = '1.5.2'
$FontforgeBin = 'C:\Program Files\FontForgeBuilds\bin'

if (-not (Test-Path "$FontforgeBin\fontforge.exe")) { throw "fontforge not found in $FontforgeBin (package fontforge)" }

$tmp = New-TempDir
try {
    git -c advice.detachedHead=false clone -q --depth 1 --branch $NordwandScriptVersion https://github.com/tywr/Nordwand-Mono "$tmp\nordwand"
    if ($LASTEXITCODE -ne 0) { throw 'git clone failed' }

    New-Item -ItemType Directory -Path "$tmp\nordwand-src" | Out-Null
    Push-Location "$tmp\nordwand-src"
    try {
        git init -q
        git fetch -q --depth 1 https://github.com/tywr/Nordwand-Mono $NordwandRev
        if ($LASTEXITCODE -ne 0) { throw 'git fetch failed' }
        git -c advice.detachedHead=false checkout -q FETCH_HEAD
        if ($LASTEXITCODE -ne 0) { throw 'git checkout failed' }

        # Use the plain (slanted) e, k, v, w and x in italics instead of their alternate forms.
        foreach ($letter in 'round\e', 'k', 'v', 'w', 'x') {
            $glyph = "src\glyphs\lowercase\${letter}_2.py"
            $text = Get-Content $glyph -Raw
            if (-not $text.Contains('    default_italic = True')) { throw "no default_italic in $glyph" }
            $text.Replace('    default_italic = True', '    italic_only = True') | Set-Content $glyph -NoNewline
        }

        $env:PATH = "$env:LOCALAPPDATA\Microsoft\WinGet\Links;$env:PATH"
        uv sync -q
        if ($LASTEXITCODE -ne 0) { throw 'uv sync failed' }
        uv run python -m generate_font --ttf --font-version $NordwandVersion
        if ($LASTEXITCODE -ne 0) { throw 'generate_font failed' }
    } finally { Pop-Location }

    New-Item -ItemType Directory -Force -Path "$tmp\nordwand\fonts\ttf" | Out-Null
    Get-ChildItem "$tmp\nordwand-src\fonts\ttf" -Filter '*.ttf' | Copy-Item -Destination "$tmp\nordwand\fonts\ttf"

    # font-patcher has no .py extension, so Windows fontforge needs -lang=py or it runs the file as a
    # native fontforge script. Don't set PYTHONHOME like fontforge.bat does: it breaks uv's python, and
    # fontforge.exe finds its bundled python without it.
    $script = "$tmp\nordwand\src\scripts\nerd_font.py"
    (Get-Content $script -Raw).Replace('"-script",', '"-lang=py", "-script",') | Set-Content $script -NoNewline
    if (-not (Select-String -Path $script -SimpleMatch '"-lang=py"' -Quiet)) { throw 'patching nerd_font.py failed' }

    Push-Location "$tmp\nordwand"
    try {
        $env:PATH = "$FontforgeBin;$env:LOCALAPPDATA\Microsoft\WinGet\Links;$env:PATH"
        uv run python -m scripts.nerd_font
        if ($LASTEXITCODE -ne 0) { throw 'nerd_font patch failed' }
    } finally { Pop-Location }

    Copy-FontsFrom "$tmp\nordwand\fonts\nerd-font"
    Register-UserFonts
    New-Item -ItemType File -Force -Path (Join-Path (Get-UserFontDir) '.nerdwand-plain-italic-ekvwx') | Out-Null
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
