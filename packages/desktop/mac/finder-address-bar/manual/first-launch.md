---
id: first-launch
title: Set up FinderPathBar and allow it to control Finder and use Accessibility
when: 'os = "macos"'
after: install
revision: 2
---

The install opens the app. If it is not running: `open -a FinderPathBar`. Steps 2 and 3 are needed again after
every rebuild.

1. In its setup dialog keep **Reserve a row in Finder** and **Start at login** ticked, then click **Continue**.
2. Allow FinderPathBar to control **Finder** when macOS asks
   (later: System Settings > Privacy & Security > **Automation**).
3. System Settings > Privacy & Security > **Accessibility**: enable FinderPathBar, for the bar in Open and Save
   dialogs. If it already looks enabled but does nothing, turn it off and on.
4. In Finder windows that were already open: View > **Show Tab Bar** once.
