# Spec Delta

## Purpose

Defines how the Awake menu-bar app keeps a Mac awake: activations and their durations, the lid-closed mode with its
guarantee that system sleep comes back, the battery threshold, the login item and the menu interactions.

## ADDED Requirements

### Requirement: An activation prevents idle sleep
While an activation is running, the app SHALL prevent idle system sleep, and SHALL prevent display sleep unless "allow
display sleep" is on. The prevention SHALL end when the app's process ends, even if the app is killed.

#### Scenario: Activate with defaults
- **WHEN** the user activates and "allow display sleep" is off
- **THEN** neither the system nor the display sleeps from idleness until the activation ends

#### Scenario: Allow display sleep
- **WHEN** the user activates with "allow display sleep" on
- **THEN** the display may sleep from idleness, but the system does not

#### Scenario: App is killed
- **WHEN** the app is killed with SIGKILL during an activation
- **THEN** macOS no longer holds the idle-sleep prevention

### Requirement: Activations have a duration
The menu SHALL offer duration presets (5 min, 15 min, 30 min, 1 h, 2 h, 5 h, indefinitely) and a default duration
that a left-click uses. A timed activation SHALL end on its own when the duration runs out.

#### Scenario: Timed activation ends
- **WHEN** the user activates for 1 h
- **THEN** the activation ends after 1 h and the icon shows the inactive state

#### Scenario: Remaining time
- **WHEN** a timed activation is running and the user opens the menu
- **THEN** the menu shows the time remaining

### Requirement: Icon click toggles, secondary click opens the menu
A left-click on the menu-bar icon SHALL toggle the activation, using the default duration. A right-click or
Ctrl-click SHALL open the menu. The icon SHALL show whether an activation is running.

#### Scenario: Toggle
- **WHEN** no activation is running and the user left-clicks the icon
- **THEN** an activation starts for the default duration and the icon shows the active state

#### Scenario: Open the menu
- **WHEN** the user right-clicks or Ctrl-clicks the icon
- **THEN** the menu opens and the activation state does not change

### Requirement: Lid-closed mode keeps the Mac awake with the lid closed
When the "keep awake with lid closed" setting is on, every activation SHALL also disable system sleep, so closing the
lid does not put the Mac to sleep. Turning the setting on or off during an activation SHALL take effect immediately.

#### Scenario: Close the lid
- **WHEN** lid-closed mode is on, an activation is running and the user closes the lid
- **THEN** the Mac keeps running

#### Scenario: Setting off
- **WHEN** lid-closed mode is off and the user closes the lid during an activation
- **THEN** the Mac sleeps as usual

#### Scenario: Toggle during an activation
- **WHEN** an activation is running and the user turns lid-closed mode off
- **THEN** system sleep is enabled again at once, and the idle-sleep prevention keeps running

### Requirement: System sleep is always restored
The app SHALL re-enable system sleep whenever an activation with lid-closed mode ends: on deactivation, at the end of
the duration, on the battery threshold and on quit. On every launch, the app SHALL re-enable system sleep before it
starts any activation, to recover from a crash.

#### Scenario: Activation ends
- **WHEN** a lid-closed activation ends for any reason while the app is running
- **THEN** system sleep is enabled again

#### Scenario: Recovery after a crash
- **WHEN** the app crashed during a lid-closed activation and is launched again
- **THEN** system sleep is enabled again before anything else runs

### Requirement: Lid-closed failures are visible
If the app cannot change the system-sleep setting (for example, the privilege rule is missing), it SHALL show an
error to the user, and the activation SHALL continue without lid-closed mode.

#### Scenario: Privilege rule missing
- **WHEN** lid-closed mode is on and the app cannot disable system sleep
- **THEN** the user sees an error saying lid-closed mode is unavailable, and the idle-sleep prevention still runs

### Requirement: A battery threshold deactivates the app
The menu SHALL show a global battery threshold (off, 10%, 20%, 30%, 50%). While running on battery at or below the
threshold, the app SHALL end any running activation, including lid-closed mode, and SHALL refuse to start a new one.

#### Scenario: Battery drains below the threshold
- **WHEN** the threshold is 20%, the Mac is on battery and the charge drops to 20%
- **THEN** the running activation ends and system sleep is enabled again

#### Scenario: Activate below the threshold
- **WHEN** the Mac is on battery below the threshold and the user tries to activate
- **THEN** no activation starts and the user is told why

#### Scenario: On AC power
- **WHEN** the charge is below the threshold but the Mac is on AC power
- **THEN** activations run as usual

### Requirement: Start at login
The menu SHALL offer a "start at login" toggle that registers or unregisters the app as a login item.

#### Scenario: Enable start at login
- **WHEN** the user turns on "start at login" and logs out and back in
- **THEN** the app is running in the menu bar

### Requirement: Settings persist
The default duration, "allow display sleep", lid-closed mode, the battery threshold and "start at login" SHALL persist
across app restarts. A running activation SHALL NOT persist: the app SHALL always launch inactive.

#### Scenario: Relaunch
- **WHEN** the user changes the settings, quits and relaunches the app
- **THEN** the settings are as the user left them and no activation is running

### Requirement: Onboarding window
The app SHALL show a welcome window on first launch, when it is reopened while running (Finder, Spotlight/Raycast,
`open -a`), and from a "Welcome…" menu item. The window SHALL show live setup status with a fix action for each
item: menu-bar icon visibility, the lid-closed privilege, start at login, lid-closed mode and the battery threshold.

#### Scenario: First launch
- **WHEN** the app launches for the first time
- **THEN** the welcome window opens in front, and the app does not become a Dock app

#### Scenario: Reopen while running
- **WHEN** the app is running and the user opens it again from Finder, Raycast or `open -a Awake`
- **THEN** the welcome window comes to the front

#### Scenario: Status updates live
- **WHEN** the window is open and the user fixes an item (for example installs the sudoers rule or allows the icon)
- **THEN** that item turns to its ready state without reopening the window

### Requirement: Hidden icon is detected
After launch, the app SHALL check whether its menu-bar icon is actually visible on screen. If it is not, the app
SHALL open the welcome window, explain that macOS is hiding the icon, and offer a button that opens the Menu Bar
settings.

#### Scenario: macOS hides the icon
- **WHEN** the icon is not visible a few seconds after launch
- **THEN** the welcome window opens with the icon item marked as hidden and an "Open Menu Bar Settings" button

#### Scenario: Icon behind the notch
- **WHEN** the menu bar is full and the icon sits behind the notch
- **THEN** the icon item is marked as hidden and offers "Move Icon Right", which moves the icon into the visible area and keeps it there across relaunches

#### Scenario: Missing privilege
- **WHEN** the sudoers rule is missing
- **THEN** the privilege item shows the exact rule, a "Copy" button and the `dots apply --with-sudo` hint, and lid-closed mode's toggle explains it is unavailable

### Requirement: Right-click opens a control panel
A right-click or Ctrl-click on the icon SHALL open a floating panel anchored under the icon, holding every control the
menu had: state and time left, start/stop, duration, display sleep, lid-closed mode, battery threshold, start at
login, Welcome… and Quit. It SHALL close on a click outside, on Escape or when the icon is clicked again.

#### Scenario: Open and change a setting
- **WHEN** the user right-clicks the icon and turns on lid-closed mode in the panel
- **THEN** the setting takes effect at once, the panel stays open, and the welcome window shows the same value

#### Scenario: Dismiss
- **WHEN** the panel is open and the user clicks elsewhere or presses Escape
- **THEN** the panel closes and the activation state is unchanged

#### Scenario: Live state
- **WHEN** a timed activation is running while the panel is open
- **THEN** the panel shows the time left counting down and an active (green) state
