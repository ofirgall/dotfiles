# Spec Delta

## Purpose

Defines how dots installs the Awake menu-bar app on a Mac: building it from source without Xcode, and the narrowly
scoped privilege that its lid-closed mode needs.

## ADDED Requirements

### Requirement: Awake builds without Xcode
The Awake app SHALL build from source with only the Command Line Tools installed: no Xcode, xibs, storyboards or asset
catalogs.

#### Scenario: Build on a Mac with only the Command Line Tools
- **WHEN** dots applies the awake package on a Mac without Xcode
- **THEN** the build succeeds and `/Applications/Awake.app` exists

### Requirement: Awake is a standalone app bundle
The installed app SHALL be a signed bundle at `/Applications/Awake.app` with its own bundle identifier
(`com.ofirgall.awake`). It SHALL run as a menu-bar-only app (no Dock icon) and SHALL NOT update itself.

#### Scenario: Launch
- **WHEN** the user opens Awake.app
- **THEN** an icon appears in the menu bar and no Dock icon appears

#### Scenario: Coexists with KeepingYouAwake
- **WHEN** KeepingYouAwake is also installed
- **THEN** the two apps keep separate settings and neither replaces the other

### Requirement: Awake is built from the personal repo's clone
dots SHALL clone `ofirgall/awake` into `~/workspace/personal/awake` and build the app from that clone, only on macOS
and never in a sandbox.

#### Scenario: Sandbox
- **WHEN** dots applies on a machine tagged `sandbox` or a non-macOS machine
- **THEN** the awake package does nothing

#### Scenario: New commit
- **WHEN** the clone's branch has a new commit and dots applies
- **THEN** the app is rebuilt from that commit

### Requirement: Only the sleep switch gets password-less root
dots SHALL install a sudoers rule that lets the user run exactly `/usr/bin/pmset -a disablesleep 0` and
`/usr/bin/pmset -a disablesleep 1` without a password, and nothing else. The rule SHALL be validated before it is
installed, so a broken rule never reaches `/etc/sudoers.d`.

#### Scenario: Allowed command
- **WHEN** the user runs `sudo -n /usr/bin/pmset -a disablesleep 1`
- **THEN** it runs without a password prompt

#### Scenario: Any other pmset command
- **WHEN** the user runs `sudo -n /usr/bin/pmset -a sleep 0`
- **THEN** sudo refuses it without a password

#### Scenario: Invalid rule
- **WHEN** the rule fails validation
- **THEN** the install step fails and `/etc/sudoers.d` is unchanged

### Requirement: The package is in the macOS desktop bundle
The awake package SHALL be part of the `mac-desktop` bundle.

#### Scenario: Apply the mac profile
- **WHEN** dots applies the mac profile
- **THEN** Awake.app and its sudoers rule are installed
