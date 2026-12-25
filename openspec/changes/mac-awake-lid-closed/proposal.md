# Proposal

## Why

Keeping the MacBook awake with the lid closed now takes a manual `sudo pmset -a disablesleep 1`, and the setting stays on
until someone turns it off. Amphetamine handles this but is closed source. KeepingYouAwake is open source but refuses
lid-closed mode by design, and it builds only with Xcode, which this Mac does not have (Command Line Tools only).

## What Changes

- New personal repo `ofirgall/awake` (under the `ofirgall` account, not `ofir-drift`; MIT license that credits
  newmarcel/KeepingYouAwake): a minimal native Swift menu-bar app that builds with the Command Line Tools alone.
  - Keeps the Mac awake through `caffeinate -di` (`-i` when "allow display sleep" is on), tied to the app's pid.
  - Duration presets (5 min to indefinitely), start at login, left-click to toggle and right-click for the menu.
  - A "keep awake with lid closed" setting that applies to every activation. It sets `pmset disablesleep 1` and
    restores 0 whenever the activation ends, the app quits, or the app launches (recovery after a crash).
  - A global battery threshold, shown in the menu, that deactivates everything while on battery below N%.
- New dots package `packages/desktop/mac/awake`: clones the repo to `~/workspace/personal/awake`, builds
  `/Applications/Awake.app`, and installs a sudoers rule that allows only `pmset -a disablesleep 0` and `1` without a
  password. Added to the `mac-desktop` bundle.

## Capabilities

### New Capabilities
- `mac-awake`: the Awake menu-bar app's behavior: activations, durations, lid-closed mode and its restore guarantees,
  battery threshold, login item, menu interactions.
- `mac-awake-install`: how dots installs Awake: source build without Xcode, the app bundle, and the narrowly scoped
  sudoers rule.

### Modified Capabilities

## Impact

- New GitHub repo `ofirgall/awake` (created with the `ofirgall` gh account).
- dotfiles: `packages/desktop/mac/awake/package.toml`, `bundles/mac/mac-desktop.toml`.
- System: `/Applications/Awake.app`, `/etc/sudoers.d/awake-pmset` (root, 0440, checked with `visudo -c`).
- Security: the user gains password-less root for exactly two `pmset` invocations. The worst outcome is a Mac that
  doesn't sleep.
- Interacts with `macos-power`'s sleep timers: `disablesleep` overrides them while lid-closed mode is active.
