# Design

## Context

See proposal.md (Why). Constraints found while exploring:

- Upstream KeepingYouAwake is Objective-C with xibs, asset catalogs, Sparkle and 8 SwiftPM sub-packages, signed with the
  author's team ID. It builds only with `xcodebuild`, and `ibtool`/`actool` are only shims without Xcode.
- Its sleep prevention is a single `caffeinate -di [-t N] -w <pid>` subprocess. That approach is enough for everything
  except a closed lid.
- A spike confirmed that `swiftc` from the Command Line Tools (Swift 6.4) builds an AppKit `NSStatusItem` app that uses
  `IOKit.ps`.
- Only `pmset disablesleep 1` (root) keeps the Mac awake with the lid closed.
- A dots package picks one provider. A `needs_root` script runs under sudo, with `HOME` reset and no `DOTS_*`, but
  `SUDO_USER` is set.

## Goals / Non-Goals

**Goals:**
- A single-file-scale Swift package (a few hundred lines) that is easy to read and patch.
- No way to leave the Mac unable to sleep for long without the app showing it.

**Non-Goals:**
- Feature parity with KeepingYouAwake: no Sparkle, no localization, no notifications center, no URL scheme, no
  "activate on external display" or app-triggered activation.
- Distribution to others: ad-hoc signed, no notarization.
- Keeping the Mac awake with the lid closed and the app not running.

## Decisions

### D1. New repo with a Swift rewrite, not a fork
Patching upstream needs Xcode (see Context). The new repo `ofirgall/awake` is created from the `ofirgall` gh account
(`gh auth switch -u ofirgall`, then switch back to `ofir-drift`). Its LICENSE is MIT, and the README credits
KeepingYouAwake for the design. *Alternative:* fork and rewrite on a branch. Rejected because the fork link implies
upstream can be merged, and it can't.

### D2. Build: SwiftPM executable and a hand-assembled bundle
`Package.swift` declares one executable target (macOS 13+, for `SMAppService`). A `Makefile`/`build.sh` in the repo
runs `swift build -c release`, assembles `Awake.app/Contents/{MacOS/Awake,Info.plist}` (`CFBundleIdentifier`
`com.ofirgall.awake`, `LSUIElement` true, version from `git describe`), signs it with `codesign --force -s -`, and
installs it with `ditto` into `/Applications`. The icons are SF Symbols (`cup.and.saucer` / `cup.and.saucer.fill`),
so the bundle has no resources. *Alternative:* plain `swiftc main.swift`. Rejected because SwiftPM keeps a multi-file
layout and `swift build` caching for free.

### D3. Idle sleep: keep upstream's caffeinate child
`/usr/bin/caffeinate -di` (or `-i`) with `-w <own pid>` and `-t <seconds>` for timed activations. `-w` makes macOS
drop the assertion if the app dies, which covers the "App is killed" scenario without our own code. The app watches
the child's termination to detect the end of a timed activation. *Alternative:* `IOPMAssertionCreateWithName`.
Equivalent while the app runs, but `caffeinate` keeps the timer and the pid tie in the OS, and it matches upstream's
proven behavior.

### D4. Lid closed: `sudo -n pmset` through a sudoers rule
`/etc/sudoers.d/awake-pmset`:

```
<user> ALL=(root) NOPASSWD: /usr/bin/pmset -a disablesleep 0, /usr/bin/pmset -a disablesleep 1
```

The app runs `/usr/bin/sudo -n /usr/bin/pmset -a disablesleep 1|0` through `Process` and checks the exit status (`-n`
fails at once if the rule is missing, which raises the error from the spec). The current state is read back from
`pmset -g` (`SleepDisabled`). *Alternatives:* an SMAppService privileged helper needs Developer ID signing and an XPC
protocol, too much for this. An `osascript ... with administrator privileges` prompt asks for the password on every
activation.

### D5. Restore paths
System sleep is re-enabled (`disablesleep 0`) in each of these cases:

```
launch ─────────────────► reset (always, before anything else)
deactivate / -t expiry ──► reset (caffeinate termination handler)
battery threshold ───────► deactivate → reset
quit (applicationWillTerminate) / SIGTERM handler ─► reset
setting toggled off ─────► reset, caffeinate keeps running
```

SIGKILL and kernel panics are covered only by the reset on the next launch. The app starts at login, so that launch
normally follows soon after.

### D6. Battery threshold
Read `IOPSCopyPowerSourcesInfo` / `IOPSGetProvidingPowerSourceType` and the internal battery's current capacity. Watch
changes with `IOPSNotificationCreateRunLoopSource`, with no polling. The threshold applies only when the power source is
the battery. Stored in `UserDefaults` like every other setting (`defaultDuration`, `allowDisplaySleep`, `lidClosed`,
`batteryThreshold`). Start at login uses `SMAppService.mainApp` and reads its status instead of storing it.

### D7. dots packaging: two packages
- `awake` (`packages/desktop/mac/awake`): `providers.git` with url `git@github.com:ofirgall/awake.git`, dst
  `~/workspace/personal/awake`, branch `main`, `pin_on_commit`, `min_rev` set to the first working commit, and `build =
  make install`. `check = test -d /Applications/Awake.app`. `when = 'os = "macos" and not(tag = "sandbox")'`.
- `awake-sudoers`: `providers.script` with `needs_root = true`. The script writes the rule for `$SUDO_USER` to a temp
  file, runs `visudo -cf` on it, then `install -m 0440 -o root -g wheel` it into `/etc/sudoers.d/awake-pmset`. `check`
  compares the installed file with the expected content. Under sudo, `$DOTS_PKG_DIR` is gone, so the rule text is
  inline in the script.
- `awake` `requires = ["awake-sudoers"]`, and both go into `bundles/mac/mac-desktop.toml`.

*Alternative:* a hook on `awake` for the sudoers rule. Hooks are for small post-steps and can't be `needs_root` in the
same way, so a separate package keeps the root step visible in `dots plan`.

## Risks / Trade-offs

- [Lid closed in a bag overheats the Mac or drains the battery] → the battery threshold, and lid-closed mode is opt-in.
- [SIGKILL or a panic leaves `disablesleep 1`] → reset on launch plus start at login. `pmset -g` shows
  `SleepDisabled 1` if anyone needs to check by hand.
- [The sudoers rule is a root grant] → limited to two exact argument lists of one binary. A broken file is impossible
  because `visudo -cf` runs before install.
- [macOS changes `pmset`'s argument matching or `disablesleep` semantics] → the error from the spec shows it, and
  idle-sleep prevention keeps working.
- [An ad-hoc signature changes on every build, and macOS may re-ask for login-item approval] → acceptable on a
  personal machine.
- [Conflict with `macos-power` timers] → none: `disablesleep` overrides timers only while active and leaves them as
  they were.

## Migration Plan

1. Create `ofirgall/awake` and push the first working commit.
2. Add both packages and the bundle entry, then run `dots plan` and `dots apply`.
3. Rollback: remove the packages from the bundle, delete `/Applications/Awake.app` and `/etc/sudoers.d/awake-pmset`,
   and run `sudo pmset -a disablesleep 0`.
