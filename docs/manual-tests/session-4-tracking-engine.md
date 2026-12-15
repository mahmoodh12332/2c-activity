# Manual tests: Session 4 (tracking engine)

> **Moved (14 Dec 2026):** these cases are in [QA_DEV2_DESKTOP.xlsx](QA_DEV2_DESKTOP.xlsx) ("Desktop" sheet, IDs S4-…), the master list for manual QA, with notes on what changed since. Update the workbook, not this file; this file keeps the original text.

Run these on Windows with the desktop app signed in (dev mode `npm run dev:desktop` is fine, or an installed build), and the admin web open on the employee's Person page.
Write the result next to each line (pass / fail + note), with the Windows version.
Records reach the admin web after the next sync (about 60 s, or 10-minute pieces for long sessions).

## A. Activity level

| # | Steps | Expected |
| --- | --- | --- |
| A1 | Type and move the mouse in one app for 2 minutes, then switch app | Person page, Timeline tab: the record shows an Activity % close to 100%; the "Input" lane on the day timeline shows strong green minutes |
| A2 | Read a page in one app for 2 minutes without touching anything (stay under the idle threshold), then switch app | The record shows a low Activity % (near 0%); the Input lane has no green for those minutes |
| A3 | Person page stats and Reports (one person and everyone) | "Activity level" shows a percentage; days before Session 4 show "-" |
| A4 | Export the Timeline CSV and the three Reports CSVs | New last columns "active seconds" / "activity level %" are filled; earlier columns unchanged |
| A5 | Pause tracking for 2 minutes while typing | Nothing is recorded for the pause except the pause itself (no activity values) |

## B. Microphone-in-use calls

| # | Steps | Expected |
| --- | --- | --- |
| B1 | Join a Microsoft Teams call (or record in Sound Recorder) for 2 minutes | Calls tab: provider "Microsoft Teams" (or "Sound Recorder"), detected by "Microphone in use"; the desktop dashboard says "In Microsoft Teams call" |
| B2 | Join a Google Meet call in Chrome or Edge | Call recorded with program "Google Chrome" / "Microsoft Edge" |
| B3 | Join a Zoom meeting (meeting window open) | Only one Zoom call is recorded (detected by "Call window"), not a second microphone call |
| B4 | Add the call program (e.g. `ms-teams.exe`) to Settings → excluded apps, repeat B1 | No call recorded |
| B5 | During a microphone-only call, leave the PC alone past the idle threshold | The user still goes idle (the microphone exemption with a cap is Session 5) |
| B6 | Leave the call and close the program | The call record ends within about 5 s; no call stays "open" afterwards. **Also check that a program that crashes during a call does not leave a call open** (end it in Task Manager) |

## C. Internet connectivity periods

| # | Steps | Expected |
| --- | --- | --- |
| C1 | Turn Wi-Fi off (or unplug the cable) for 2 minutes while working, then reconnect | Person page → "Internet outages": one row, lost about when you disconnected (within 15 s), back when you reconnected, "Connection restored"; amber marks on the Events lane |
| C2 | During C1, keep working | Apps and websites keep being recorded; they upload within a minute of reconnecting (desktop log: `[network] internet reachable again`) |
| C3 | Disconnect for only 10 seconds | No outage recorded (one failed check is ignored) |
| C4 | Disconnect, then pause tracking, reconnect, resume | Outage row ends at the pause with "Still offline when tracking was paused"; nothing recorded while paused |
| C5 | Disconnect, then sign out | Outage row ends "Still offline when tracking stopped" (uploaded after the next sign-in with the internet back) |
| C6 | Disconnect, then end the app in Task Manager, reconnect and start it | Outage row with "End not recorded" |
| C7 | Put the PC to sleep for 2 minutes and wake it | No outage recorded just for waking up |
| C8 | Behind the company proxy/firewall (if any) | No false outages during a normal day |

## D. Titles, URLs and per-app exclusion

| # | Steps | Expected |
| --- | --- | --- |
| D1 | Default settings: visit a few pages on one site, and edit a file in an app | Websites tab: full URLs and page titles; Applications tab: every window title with its time |
| D2 | Settings → URL mode "domain only" | New website records show only the domain, no page titles |
| D3 | Add `chrome.exe` to excluded apps, browse in Chrome | No website or app records for Chrome, even with the extension installed |
| D4 | Add an app (e.g. `notepad.exe`) to excluded apps while it is in front | Its record stops at the moment the setting arrives; nothing more is recorded for it |
| D5 | First start after the update | Consent notice shows again (version 3) and mentions activity level, microphone use and internet drops |
