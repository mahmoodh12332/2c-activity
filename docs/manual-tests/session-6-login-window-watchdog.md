# Manual tests: Session 6 (on-top sign-in window and watchdog)

> **Moved (14 Dec 2026):** these cases are in [QA_DEV2_DESKTOP.xlsx](QA_DEV2_DESKTOP.xlsx) ("Desktop" sheet, IDs S6-…), the master list for manual QA, with notes on what changed since. Update the workbook, not this file; this file keeps the original text and the Session T results.

Run these on an **installed** build (`npm run dist:desktop`, then the installer). The watchdog is not created in dev mode.
Write the result next to each line (pass / fail + note), with the Windows version and the monitor setup.

To turn the on-top window off while developing: start the app with `AMP_LOGIN_GUARD=off`.

## A. Sign-in window on top (remind only)

| # | Steps | Expected |
| --- | --- | --- |
| A1 | Sign out from the app | Sign-in window appears, compact (about 560×720), centred on the monitor with the mouse, focused, cursor in Email |
| A2 | Click another app (e.g. Notepad) and maximise it | Sign-in window stays above it; you can still type in Notepad (focus is not taken back) |
| A3 | Close the sign-in window (X) | Within 15 s it comes back on top |
| A4 | Try to minimise / resize it | Minimise and resize are not offered while signed out |
| A5 | Sign in | Window returns to its previous size and position, no longer on top, can be resized and minimised |
| A6 | Accept consent on a new account (or after the consent version bump to 2) | Consent notice also stays on top until accepted; the notice mentions the watchdog task |
| A7 | Start the app with no saved session (fresh profile), including from "start with Windows" (`--hidden`) | Sign-in window shows on top even though the app started hidden |
| A8 | Tray menu while signed out | First item reads "Sign in"; clicking it brings the sign-in window forward |
| A9 | The PC is never locked and no app is blocked at any point | Pass if true |

## B. Multiple monitors

| # | Steps | Expected |
| --- | --- | --- |
| B1 | Two or three monitors, sign out | Sign-in window on the monitor with the mouse; a small "you are signed out" reminder on top on each other monitor |
| B2 | Press "Sign in on this screen" on a reminder | Sign-in window moves to that monitor and is focused; the other monitor now shows a reminder |
| B3 | Plug in a monitor while signed out | A reminder appears on it within a moment |
| B4 | Unplug the monitor that has the sign-in window | Sign-in window moves to the primary monitor; no reminder left behind |
| B5 | Change resolution / scaling (100 % → 150 %) on one monitor | Windows stay centred and inside the screen |
| B6 | Mixed DPI (laptop 150 % + external 100 %) | Text is sharp, nothing cut off |
| B7 | Sign in | All reminders close |

## C. Full-screen apps

| # | Steps | Expected (remind only: being covered is accepted) |
| --- | --- | --- |
| C1 | Browser full-screen (F11) while signed out | Sign-in window shows above it, or within 15 s |
| C2 | PowerPoint slide show | Note the result; covering is accepted |
| C3 | Video player full-screen | Note the result |
| C4 | Exclusive full-screen game / DirectX app (if available) | Expected to cover the window; note it |
| C5 | Teams/Zoom screen share of the whole screen while signed out | The sign-in window and reminders show **black/empty** to viewers (content protection) |

## D. Content protection and capture

| # | Steps | Expected |
| --- | --- | --- |
| D1 | Snipping Tool / PrtScn while the sign-in window is open | The sign-in window area is black or missing in the capture |
| D2 | Same after signing in | The normal window is captured normally (protection is only on while signed out) |
| D3 | OBS display capture of the sign-in window | Window area is black |

## E. Remote Desktop (RDP)

| # | Steps | Expected |
| --- | --- | --- |
| E1 | RDP into the PC, sign out of the app | Sign-in window on top inside the RDP session |
| E2 | RDP with multiple monitors (`/multimon`) | Reminders on every remote monitor |
| E3 | Disconnect RDP and reconnect (resolution changes) | Windows re-centred on the new screen size, no errors in the log |
| E4 | RDP session logged off from the server side | Next start does **not** report "app closed unexpectedly" |

## F. Accessibility

| # | Steps | Expected |
| --- | --- | --- |
| F1 | Keyboard only: Tab through Email → Password → Sign in → Forgot password; Enter submits | All reachable, focus ring always visible |
| F2 | Wrong password | Error is read out by Narrator / NVDA; password field cleared and focused |
| F3 | Narrator / NVDA on the sign-in window | Window title "Sign in - Activity Monitor Pro", fields read with labels |
| F4 | Narrator on a reminder window | Reads "Activity Monitor Pro: you are signed out" and the button |
| F5 | Windows high-contrast theme (Settings → Accessibility → Contrast themes) | Borders, buttons and focus outline visible; colours follow the theme |
| F6 | Text size 150 % (Settings → Accessibility → Text size) | Form still usable, nothing cut off (scroll if needed) |
| F7 | Consent notice with keyboard | The notice box can be focused and scrolled with arrow keys; checkbox and buttons reachable |

## G. Watchdog and tamper events

| # | Steps | Expected |
| --- | --- | --- |
| G1 | Fresh install, sign in, accept consent | Task Scheduler (non-admin account) shows "Activity Monitor Pro Watchdog (*username*)": every 5 min, run only when user is logged on, no AC-power condition |
| G2 | End "Activity Monitor Pro" in Task Manager while signed in | Within 5 min the app is running again (tray icon, no window pops up) |
| G3 | After G2, check the person page in the admin panel | App event "App closed unexpectedly" with the minutes it was down; Alerts page shows an "App closed unexpectedly" alert |
| G4 | Watchdog fires while the app is running (Task Scheduler → Run) | Nothing visible happens; no window pops up |
| G5 | Admin allows Quit; choose Quit from the tray | App does not come back by itself until the next Windows sign-in or a manual start; no "unexpected" event |
| G6 | Windows restart / sign out of Windows with the app running | No "unexpected" event after the next start |
| G7 | Auto-update installs a new version | No "unexpected" event; the task still exists after the update |
| G8 | Install a new version by hand over a running copy | No "unexpected" event |
| G9 | Uninstall from Settings → Apps | App closes; the watchdog task is gone from Task Scheduler; no app restarts afterwards |
| G10 | Laptop on battery: kill the app | Watchdog still restarts it |
| G11 | Two Windows users on one PC, both signed in to the app | Each has their own task; killing one user's app does not affect the other |
| G12 | Personal PC, standard (non-admin) account | Everything above works without a UAC prompt |

## Results: Session T (10 Dec 2026)

Build: `ActivityMonitorPro-Setup-0.2.0.exe` (unsigned) from `npm run dist:desktop`. Backend: Firebase `desktop-activity`, S5 rules and indexes deployed, **no Cloud Functions** (Spark plan), so admin-panel checks are N/A (local-only direction, see `docs/PLAN.md` section 1).

**First run invalid:** A1–A9 were reported as pass, and C1–C3 (window covered), D1 (Snagit captured it) and F2 (password not cleared) as fail. The installed `app.asar` turned out to be a pre-Session 6 build from 16:23 (no sign-in guard code; the app log had no `[guard]` lines, and the window had no capture protection or topmost flag while signed out). The Session T installer had not replaced it, probably because the old app was still running and both builds are version 0.2.0. All S6 tests are re-run on the correct build.

| # | Result | PC / setup | Note |
| --- | --- | --- | --- |
| G3 | N/A | | Admin panel alert needs Cloud Functions; parked with central storage |
