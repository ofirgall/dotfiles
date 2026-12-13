---
id: cursor
title: Pointer size 1.75, white fill, black outline (needs Full Disk Access or System Settings)
when: 'os = "macos"'
after: files
check: 'u=com.apple.universalaccess; [ "$(defaults read $u mouseDriverCursorSize 2>/dev/null)" = 1.75 ] && [ "$(defaults read $u cursorFill 2>/dev/null | tr -d " \n")" = "{alpha=1;blue=1;green=1;red=1;}" ] && [ "$(defaults read $u cursorOutline 2>/dev/null | tr -d " \n")" = "{alpha=1;blue=0;green=0;red=0;}" ]'
revision: 1
---

macOS only lets an app with Full Disk Access write `com.apple.universalaccess`, so dots cannot
set the pointer from an ordinary terminal. Either:

- System Settings > Accessibility > Display > Pointer: **Pointer size** 1.75, **Pointer fill
  color** white, **Pointer outline color** black. Or
- give your terminal Full Disk Access (System Settings > Privacy & Security > Full Disk Access),
  quit and reopen it, then run:

```sh
defaults write com.apple.universalaccess mouseDriverCursorSize -float 1.75
defaults write com.apple.universalaccess cursorFill -dict alpha -float 1 blue -float 1 green -float 1 red -float 1
defaults write com.apple.universalaccess cursorOutline -dict alpha -float 1 blue -float 0 green -float 0 red -float 0
```

The check closes this once all three values match (`dots todo check`).
