# Tasks

## 1. Repo and build skeleton (ofirgall/awake)

- [x] 1.1 Create `ofirgall/awake` from the `ofirgall` gh account (`gh auth switch -u ofirgall`, create it, switch back to `ofir-drift`), clone it to `~/workspace/personal/awake`, add an MIT LICENSE and a README that credits KeepingYouAwake; verify with `gh repo view ofirgall/awake` and that `gh auth status` shows `ofir-drift` active again
- [ ] 1.2 Add `Package.swift` (one executable target `Awake`, macOS 13+, plus a test target for the pure logic) and a `Makefile` with `build`/`bundle`/`install`/`test` targets that build with `swift build -c release`, assemble `Awake.app` with an Info.plist (`com.ofirgall.awake`, `LSUIElement`, version from `git describe`), sign it with `codesign -s -` and install it with `ditto`; verify `make install` with only the Command Line Tools produces `/Applications/Awake.app`, `codesign -v` passes, and launching it shows a menu-bar icon and no Dock icon
- [x] 1.3 Confirm which test framework works with the Command Line Tools alone (swift-testing, else XCTest, else a `selftest` executable target) and wire `make test` to it; verify `make test` runs a trivial test

## 2. Activations (idle sleep, durations, clicks)

- [x] 2.1 Implement the caffeinate controller (`-di`/`-i`, `-w <pid>`, `-t` for timed) with argument building as pure, unit-tested logic; verify `make test` covers every duration and display-sleep combination, and `pmset -g assertions` shows the assertion during an activation and none after `kill -9` of the app
- [ ] 2.2 Implement the status item: left-click toggles with the default duration, right-click/Ctrl-click opens the menu, and the icon reflects the state (SF Symbols); verify by hand against the "Icon click toggles" scenarios
- [ ] 2.3 Add the menu: duration presets, default duration, remaining time for timed activations, "allow display sleep", Quit; persist the settings in UserDefaults; verify a 5-minute activation ends on its own, and settings survive a relaunch while the app launches inactive

## 3. Lid-closed mode

- [ ] 3.1 Implement the sleep switch (`sudo -n /usr/bin/pmset -a disablesleep 0|1`, reading `SleepDisabled` from `pmset -g`) with a visible error and no lid-closed mode when sudo fails; verify that with no sudoers rule, enabling it shows the error and the activation still runs
- [ ] 3.2 Wire the "keep awake with lid closed" setting into activations: on at start, off on deactivate, timer end, setting off, quit and SIGTERM, and a reset on every launch before anything else; verify each D5 path with `pmset -g | grep SleepDisabled`, including `kill -9` followed by relaunch
- [x] 3.3 Document lid-closed mode, the sudoers line it needs and the heat warning in the README; verify the README's rule text matches what task 5.1 installs

## 4. Battery threshold and login item

- [ ] 4.1 Implement the battery monitor (`IOPSNotificationCreateRunLoopSource`, power source type, capacity) and the threshold decision as pure, unit-tested logic; verify `make test` covers on-battery below, at and above the threshold, AC below the threshold, and "off"
- [ ] 4.2 Add the threshold menu (off/10/20/30/50%), deactivate on crossing it, and refuse activation with a message below it; verify on battery with a threshold above the current charge that activation is refused and a running lid-closed activation ends with `SleepDisabled 0`
- [ ] 4.3 Add a "start at login" toggle through `SMAppService.mainApp` that reads its status from the service; verify the app comes back after logout/login and the toggle reflects System Settings > Login Items
- [x] 4.4 Push the first working commit to `ofirgall/awake` main and note its short SHA for `min_rev`; verify `git ls-remote` shows it

## 5. dots packages

- [x] 5.1 Add `packages/desktop/mac/awake-sudoers/package.toml` (`providers.script`, `needs_root`, macOS and not sandbox): write the rule for `$SUDO_USER` to a temp file, `visudo -cf` it, `install -m 0440 -o root -g wheel` it to `/etc/sudoers.d/awake-pmset`, and a `check` that compares the content; verify `dots lint`, `dots apply`, then `sudo -n /usr/bin/pmset -a disablesleep 0` succeeds and `sudo -n /usr/bin/pmset -a sleep 0` is refused
- [x] 5.2 Add `packages/desktop/mac/awake/package.toml` (`providers.git`, `git@github.com:ofirgall/awake.git`, dst `~/workspace/personal/awake`, branch main, `min_rev` from 4.4, `pin_on_commit`, `build = "make install"`, check `test -d /Applications/Awake.app`, `requires = ["awake-sudoers"]`, macOS and not sandbox, comments in the style of dopamine/claude-swap); verify with `dots lint` and that `dots plan` shows both packages
- [x] 5.3 Add `awake-sudoers` and `awake` to `bundles/mac/mac-desktop.toml`; verify `dots apply` on this Mac installs both and `dots status` reports them as up to date

## 7. Onboarding

- [x] 7.1 Add the welcome window (built in code, SF Symbols, native look: title, one-line pitch, a live checklist with status glyphs and a fix button per item, a "Done" button) opened on first launch, on reopen (`applicationShouldHandleReopen`) and from a "Welcome…" menu item, brought to front without a Dock icon; verify `open -a Awake` while running brings it up, and deleting the `com.ofirgall.awake` defaults then relaunching shows it once
- [x] 7.2 Detect icon visibility (status item window on screen and not occluded) a few seconds after launch and on screen changes; open the welcome window when hidden, with an "Open Menu Bar Settings" button whose URL is checked to open the Menu Bar pane on macOS 26; verify on this Mac, where the icon is currently hidden
- [x] 7.3 Show the lid-closed privilege status from `sudo -n -l`, with the exact rule, a Copy button and the `dots apply --with-sudo` hint when missing; refresh items when the window becomes key and on a short timer while open; verify with the rule installed it shows ready
- [x] 7.4 Document onboarding and the hidden-icon fix in the README; verify the README matches the window's wording

## 8. Control panel (inspired by Burnrate)

- [x] 8.1 Replace the right-click NSMenu with a SwiftUI panel in a nonactivating borderless NSPanel anchored under the status item (glass `thickMaterial` shell, 20pt corners, capsule pill pickers, violet idle / green active tint, adapted from ~/workspace/work/Burnrate's PanelChrome, PillPicker and AwakeButton with MIT credit in the README); verify `make install` builds with the Command Line Tools only and right-click opens it under the cup
- [x] 8.2 Wire every control to the same settings and actions as the welcome window, with live state (countdown, active tint) and dismiss on outside click, Escape and icon click; verify a toggle in the panel shows up in the welcome window and vice versa, and SleepDisabled is 0 after the checks

## 6. Integration

- [ ] 6.1 End-to-end on this MacBook: enable lid-closed mode, activate, close the lid for a minute while a `ping`/`sleep` loop logs timestamps, reopen, deactivate; verify the log has no gap and `pmset -g` shows `SleepDisabled 0` afterwards

## Workflow follow-up

- Commit the dotfiles changes (not AGENTS.md or the claude/codex settings) when the user asks.
- Archive the change with `/opsx:archive` once it's verified.
