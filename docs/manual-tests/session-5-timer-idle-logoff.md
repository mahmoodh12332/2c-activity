# Manual tests: Session 5 (timer, breaks, automatic sign-out, session audit)

> **Moved (14 Dec 2026):** these cases are in [QA_DEV2_DESKTOP.xlsx](QA_DEV2_DESKTOP.xlsx) ("Desktop" sheet, IDs S5-…), the master list for manual QA, with notes on what changed since. Update the workbook, not this file; this file keeps the original text.

Run on an **installed** build (`npm run dist:desktop`, then the installer), with the Session 5 Firestore rules, indexes and Cloud Functions deployed (`npm run deploy:rules`, `npm run deploy:functions`). Older rules refuse the new event types, and the desktop sync drops refused records as "already saved".
Write the result next to each line (pass / fail + note), with the Windows version and the monitor setup.

For faster idle tests, set **Idle after = 1 minute** and **Warning length = 15 s** in admin Settings (put them back afterwards).

## A. Timer window

| # | Steps | Expected |
| --- | --- | --- |
| A1 | Sign in (new consent notice, version 4) | Consent mentions the automatic sign-out and the computer name. After accepting, a small timer window shows "Worked today" counting from 00:00:00 (or today's earlier total on this PC), "Signed in at …", and the computer name under your name |
| A2 | Press **Pause…** | The admin's break reasons are listed (default Break, Lunch, Meeting (offline), Other); the first one has keyboard focus |
| A3 | Choose **Lunch** | Timer stops; line reads "On a break: Lunch since …"; tray icon turns grey; tray menu shows "Paused: Lunch" and **Resume** |
| A4 | Press **Resume** after 2 minutes | Timer continues from where it stopped; "Breaks 00:02:…" shows under the timer |
| A5 | Tray menu → Pause → a reason | Same as A3 from the tray |
| A6 | Press **Stop / Sign out** → **Keep working** | Nothing changes |
| A7 | Press **Stop / Sign out** → **Stop and sign out** | Sign-in window comes back on top (S6 guard); admin Team page shows "Signed out" |
| A8 | Sign in again the same day | Timer continues from the earlier total (not from zero) |
| A9 | Sign in as a different user on the same PC | Timer starts from zero |
| A10 | No settings page, no dashboard | The window only has the timer, the controls, "My sessions today", and a footer (upload status, version, log files) |
| A11 | Keyboard only + Narrator/NVDA | Every control reachable with Tab, announced with its name; visible focus outline |

## B. Idle warning and automatic sign-out

| # | Steps | Expected |
| --- | --- | --- |
| B1 | Leave keyboard and mouse alone for the idle time | A "Are you still there?" window appears on top of **every** monitor, with a countdown; the one under the mouse has focus; the timer stops at the last input |
| B2 | Move the mouse during the countdown | Warning closes on every monitor; tracking continues; the idle stretch shows as Idle on the admin timeline |
| B3 | Let it appear again, press **Still here** (or Enter) | Same as B2 |
| B4 | Let the countdown run out | Signed out; sign-in window shows "You were signed out after N minutes without keyboard or mouse input…"; admin Person timeline has **no** idle block for that stretch (cut back to the last input); Sessions tab shows "Signed out: no activity" with the discarded length and the computer |
| B5 | Close or minimise a warning window (Alt+F4 / Win+D) | It comes back on top within 3 s |
| B6 | Screen capture / Teams screen share during the warning | The warning shows black (content protection) |
| B7 | Plug in / unplug a monitor during the warning | A warning appears on the new monitor / the removed one's window goes away |
| B8 | Full-screen video or PowerPoint during the countdown | Note whether the warning shows above it (being covered is accepted: remind only) |
| B9 | During work hours, let a timeout happen | Admin Alerts shows "Signed out for inactivity" with the time and minutes; outside work hours no alert |

## C. Calls postpone sign-out (capped)

| # | Steps | Expected |
| --- | --- | --- |
| C1 | Join a Teams call (microphone in use), don't touch keyboard/mouse past the idle time | No warning; the call keeps counting; timer keeps counting |
| C2 | Set the call cap to 2 minutes, repeat C1 | Warning appears about idle time + 2 min after the last input; the call record ends when the warning started |
| C3 | Zoom meeting window, same as C1/C2 | Same behaviour (the cap applies to every kind of call) |
| C4 | Set the cap to 0, repeat C1 | Warning at the normal idle time even in a call |
| C5 | End the call while not touching anything for longer than the idle time | Warning shows right after the call ends; the call time stays counted |

## D. Lock, sleep, user switch, Windows sign-out

| # | Steps | Expected |
| --- | --- | --- |
| D1 | Win+L while tracking | Signed out at once. After unlocking: sign-in window with "signed out because the computer was locked"; Sessions tab: "Signed out: screen locked" |
| D2 | Win+L while **paused** | Also signed out; the pause record ends at the lock time |
| D3 | Sleep (Start → Sleep) or close the laptop lid | After waking: signed out, "computer went to sleep"; nothing recorded while asleep |
| D4 | Switch user (Ctrl+Alt+Del → Switch user) | Signed out as "screen locked" (Windows locks the session first) |
| D5 | Sign out of Windows / restart with tracking on | No "app closed unexpectedly" alert; after signing back in, Sessions tab shows "Signed out: Windows shut down" and the last minutes before it were uploaded |
| D6 | Remote Desktop: disconnect the RDP session | Note the result (Windows usually locks the session, so expect a sign-out) |

## E. Flush before every sign-out (offline)

| # | Steps | Expected |
| --- | --- | --- |
| E1 | Wi-Fi off, work 2 minutes, press Stop / Sign out | Sign-out completes within about 10 s even offline |
| E2 | Wi-Fi on, sign in as the same user | The 2 minutes and the sign-out event upload; nothing lost |
| E3 | Wi-Fi off, let a timeout happen, Wi-Fi on, sign in | The timeout event and the work before it upload |
| E4 | Kill the app in Task Manager while offline, start it again, sign in online | Queue survives (records uploaded); "app closed unexpectedly" alert as in S6 |

## F. Admin: Sessions tab, end session, computers, settings

| # | Steps | Expected |
| --- | --- | --- |
| F1 | Admin → **Sessions** | Today's sign-ins, sign-outs (each reason), app closed / killed, internet lost / outages, with person, computer and detail; filters for person, dates, kind and computer; CSV export |
| F2 | Person page → **End session** while the person is tracking | Within seconds the desktop signs out with "Your administrator ended your session"; audit log "Ended session"; Sessions tab "Session ended by admin" |
| F3 | Person page → Computers → **End session here** with the person signed in on two PCs | Only that PC signs out |
| F4 | Computers → **Remove** | That PC signs out at once ("removed this computer…") and signing in there signs out again immediately with the same notice; other PCs keep working; audit "Removed computer" |
| F5 | **Allow again** | Signing in on that PC works again |
| F6 | End session sent while the PC is offline | The PC signs out when it comes back online (only if the request is newer than its sign-in) |
| F7 | Settings → turn **Activity level** off, save | Within seconds the desktop stops sampling: new app/browser records have no activity level ("-" on the Person timeline); turning it on again measures again |
| F8 | Settings → change break reasons | The Pause list and the tray submenu update without restarting the app |
| F9 | Reports → a person who worked after work hours | "After hours" stat and column show that time; CSVs have an "after hours (h)" column at the end |
| F10 | Team page | A paused person shows "On a break: Lunch"; signed-out people show the reason ("Signed out: no activity", "screen locked", …) |
| F11 | Employee: timer window → **My sessions today** | Shows their own sign-ins/outs, pauses and outages with the computer name |
