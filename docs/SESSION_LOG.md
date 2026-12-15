# Session log

One entry per session, newest at the bottom. Written at the end of each session, before any push.
Each entry is the full session summary as shown to the user at the end of the session: what was built, results, differences from the plan, what is still open, and the next session's prompt.

Template:

````
## <Server-Session N | Client-Session N | Test N> (<Dev 1 | Dev 2>, <track>): <title> (YYYY-MM-DD)

**Branch:** <branch used>

**Before starting:** <git state at the start; questions confirmed>

### What was built
- **<Feature>:** what it does, in plain words, and where the code is.
- ...

### Results
- `npm test`: pass/fail (<count>, <new>)
- `npm run typecheck`: pass/fail
- `npm run test:server-db`: pass/fail/not run (<why>) (server track; `npm run test:rules` until Client-Session 2 removes it)
- Other checks: <builds, checks on real Windows, ...>

### Differences from the plan
- **<Topic>:** what the plan said, what was done instead, and why.

### Still open (added to PLAN.md)
- ...

### Next session prompt
```
<ready-to-paste prompt>
```

**Pushed** yes (commit <sha> "<subject>") / no
````

## Session 0: Discovery and plan (2026-12-10)

*Entry rebuilt in the detailed format during Session 6. The chat summary of Session 0 was not kept, so this entry is put together from the original log entry, the Session 0 commit and `docs/PLAN.md`.*

**Before starting:** new repository with the v0.2.0 prototype ("Activity Monitor Pro") already committed. No plan, working rules or session log existed yet.

### What was built
- **Review of the prototype:** compared the 08 Dec 2026 meeting notes with the v0.2.0 code: desktop app (Electron + React), admin web (Angular), Cloud Functions and Firestore rules. Tracking, auto-start, our own database and admin-only company settings already work. Missing: input-based active time, a simpler desktop screen, 2C Health login, the nightly 2C sync, the EOD report, combined reports and AI chat.
- **Feature list merged:** worked the "Build feature list" (a Time Doctor parity review for remote healthcare teams) into the plan. Recorded its decisions and added a traceability table in `docs/PLAN.md` section 4, showing each feature's priority, status (Done / Partial / New / Won't build) and the session that builds it.
- **Decisions recorded (`docs/PLAN.md` section 1):** data stored on a server the company controls; remind-only on-top login window (no kiosk, no OS lock); company and personal PCs; Windows only; auto-logoff ends the tracker session only; idle threshold set by the admin; idle minutes discarded; no screen capture ever; window titles recorded (Q14); timer starts on login (Q1); Stop = EOD form then sign out (Q2); activity level = active seconds per minute (Q4); 2C Health login for users and admins; desktop shows timer + Pause/Resume + Stop only; settings in the admin web only; auto-start on boot kept.
- **Admin panel parity (`docs/PLAN.md` section 2):** every existing admin page and feature is kept unchanged (Team, Person, Reports, Alerts, Audit log, Users, Settings, live time zones). Session 3 cannot finish until this checklist passes against the new server. Also added the list of new admin actions, by session.
- **Local storage stack proposed (`docs/PLAN.md` section 3):** PostgreSQL 16 + Node.js/Fastify API with Drizzle migrations, pg-boss jobs, Server-Sent Events for live updates, 2C login → our own JWT, Caddy for HTTPS, Docker Compose, nightly encrypted backups. The desktop keeps its encrypted offline queue. Includes why SQLite does not fit the server, and what Firebase pieces this replaces.
- **Session plan (`docs/PLAN.md` section 6):** 12 sessions. Server foundation, jobs and the switch-over come first (S1–S3), then tracking engine (S4), timer/breaks/auto-logoff (S5), on-top login window and watchdog (S6), 2C login (S7), EOD/manual time/leave (S8), 2C sync (S9), dashboards and exports (S10), hardening and 1.0 (S11), AI and extras (S12, future).
- **Open questions, dependencies and risks (`docs/PLAN.md` section 7):** questions Q0a to Q19, each with a proposed default so work can go on; who blocks what (Imran for 2C APIs, IT/management for the server, the Account Manager for stakeholder questions, Mahmood for the prototype handover); risks such as PHI in titles and URLs, self-hosting duties, personal devices, topmost windows being covered, and the unsigned installer.
- **Working rules:** `CLAUDE.md` with the mandatory session workflow (start checks, stay in scope, end-of-session tests, summary, plan update, next prompt), push only on request, commit message rules and project facts. Also created this session log.
- **Storage brief for the product owner:** a one-page brief written as a Claude Doc: https://claude.ai/artifact/BfoGwjet9cBsifXmfREZtt

### Results
- `npm test`, `npm run typecheck`, `npm run test:rules`: not run (no code changed).

### Differences from the plan
- **Plan reshaped twice in the session:** it started as Sessions 1 to 7, became Sessions 1 to 9 after the feature list was merged, then 12 sessions once Q0 was answered (self-hosted server first, so new features are built only once).
- **Order changed while the storage decision is pending:** the product owner still has to confirm local storage. Sessions 1–3 and 7–9 wait for that decision; the interim order is Session 6 → 4 → 5 (desktop-first).

### Still open (added to PLAN.md)
- Local storage decision to be confirmed by the product owner (brief linked above).
- Q0a/Q0b: where the server runs and who maintains it.
- Q3, Q5–Q13, Q15–Q19 open with proposed defaults (Q17 later answered in Session 6).
- Q18: Users page after 2C login. Q19: full URLs or domain only by default.
- Answered in this session: Q0 (self-hosted PostgreSQL), Q1, Q2, Q4, Q14.

### Next session prompt
```
Run Session 6 from docs/PLAN.md (Always-on-top login window and watchdog).
Follow CLAUDE.md: first read docs/PLAN.md and docs/SESSION_LOG.md, run git fetch
and git status, and tell me if anything is waiting to be pushed.
The local-storage decision is still pending (see the status note in PLAN.md
section 6): keep this session desktop-only and don't add new Firebase
collections. Confirm Q17 with me (use the proposed default if I don't answer)
and implement the Session 6 checklist with tests and the manual test checklist.
At the end: run tests and typecheck, show the session summary, record it in
docs/SESSION_LOG.md, update docs/PLAN.md, and give me the next session's prompt
(Session 4, unless the storage decision has arrived). Do not push unless I ask.
```

**Pushed** yes (commit b43e5ea "Add product plan, working rules and session log (Session 0)")

## Session 6: Always-on-top login window and watchdog (2026-12-10)

**Before starting:** git was clean and in sync with `origin/main`; nothing was waiting to be pushed. Q17 confirmed with the user: the proposed default, yes, with consent and clean uninstall.

### What was built
- **Sign-in window on top:** while nobody is signed in (and during the consent screen), the app shows a small sign-in window on top, on the monitor where the mouse is. Every other monitor gets a small "you are signed out" reminder with a **Sign in on this screen** button. If the user closes, minimises or covers these windows, they come back on top within 15 seconds, but they never take the keyboard away from what the user is typing. Plugging in or unplugging a monitor, or changing resolution, is handled. Nothing is locked: this is remind only. Code: `apps/desktop/src/main/loginGuard.ts`; reminder page `apps/desktop/src/renderer/src/Reminder.tsx` (loads without Firebase). Set `AMP_LOGIN_GUARD=off` to turn it off while developing.
- **Hidden from capture:** the sign-in, consent and reminder windows show black in screenshots and screen shares (Electron content protection).
- **Accessibility:** labelled fields, the cursor starts in the first empty field, errors are read out by screen readers (`role="alert"`), a wrong password clears and refocuses the password field, everything works from the keyboard with a visible focus outline, Windows high-contrast themes are supported, and the consent text can be scrolled with the keyboard.
- **Watchdog:** a Windows scheduled task for each user ("Activity Monitor Pro Watchdog (*username*)"), set up without admin rights, that starts the app again (hidden) if it isn't running. It checks every 5 minutes, runs only while the user is logged on, and also runs on battery. The installed app creates it after the employee accepts consent. Both installers (`installer/installer.nsi` and the electron-builder include `build/installer.nsh`) delete it on uninstall. Code: `apps/desktop/src/main/watchdog.ts`.
- **"App closed unexpectedly" event:** the app keeps a small run file in its app-data folder. On start-up it notices when the last run was killed or crashed, and records an `app_killed` event for the user who was signed in, with how long the app was down and how it came back. Normal ways of closing don't count: Quit, updates, Windows shutting down or logging off, and the installer (which leaves a marker file before closing the app). If the admin allows Quit and the user chooses it, the watchdog doesn't restart the app until the next Windows sign-in. Code: `apps/desktop/src/main/runState.ts`.
- **Admin side:** `app_killed` added to the shared types and allowed in the Firestore rules (with a rules test case). A new Cloud Function `onAppEventCreated` writes the alert into the existing alerts list, at any time of day. The admin Alerts and Person pages label it "App closed unexpectedly". No new Firebase collections.
- **Consent text:** now says the app adds a scheduled task that restarts it, that admins are told if it is closed from Task Manager or crashes, and that uninstalling removes the task. `CONSENT_VERSION` raised from 1 to 2.
- **Manual test checklist:** `docs/manual-tests/session-6-login-window-watchdog.md` covers the on-top window, multiple monitors, full-screen apps, screen capture, Remote Desktop, accessibility and the watchdog (sections A to G).

### Results
- `npm test`: pass (54 tests, 23 of them new).
- `npm run typecheck`: pass (desktop, admin web, functions).
- `npm run test:rules`: **not run.** The Firestore emulator needs Java 11 or newer, and this PC only has Java 8 (`firebase` is not installed globally either). The new rules test for `app_killed` has never been run.
- The desktop app builds (`npm run build:desktop`), and the reminder window loads a 1.4 kB chunk without Firebase.
- On this PC, from a shell without admin rights, Windows accepted the watchdog task with the right settings (interactive only, every 5 minutes, no power conditions). A disabled test copy was used and deleted straight away.

### Differences from the plan
- **Who creates the watchdog task:** the plan said the installer. The app creates it instead, after the employee accepts the consent text, so it has the correct program path and only exists with consent. Both installers remove it on uninstall.
- **Everyone sees the consent screen once more:** the consent text now mentions the watchdog, so its version went from 1 to 2. Session 11 will change it again for the final text.
- **Warning window protection moved to Session 5:** the plan put content protection on "login and warning windows" in Session 6, but the idle warning window is built in Session 5. The S5 checklist now says to build it like the S6 reminder windows, with content protection.

### Still open (added to PLAN.md)
- Run the manual checklist on an installed build (multi-monitor, full-screen apps, RDP, Narrator/NVDA, high contrast, non-admin account) and record the results in the file.
- Install Java 11+ so the rules tests can run.
- Move the `app_killed` alert to the new server in Session 2.
- The watchdog briefly starts a second copy of the app every 5 minutes, which exits at once. If that is noticeable on slow PCs, consider a small launcher program in Session 11.

### Next session prompt
```
Run Session 4 from docs/PLAN.md (Tracking engine).
Follow CLAUDE.md: first read docs/PLAN.md and docs/SESSION_LOG.md, run git fetch
and git status, and tell me if anything is waiting to be pushed.
The local-storage decision is still pending (see the status note in PLAN.md
section 6): keep this session desktop-first, put new record shapes in
packages/shared and the desktop queue, use today's Firebase only where needed,
and don't add new Firebase collections unless you ask me first.
Confirm Q19 with me (use the proposed default if I don't answer) and implement
the Session 4 checklist (activity level, microphone-in-use calls, connectivity
periods, titles/URLs and per-app exclusion verified) with tests.
At the end: run tests and typecheck (and test:rules if firestore.rules changed),
show the session summary, record it in docs/SESSION_LOG.md, update docs/PLAN.md,
and give me the next session's prompt (Session 5, unless the storage decision
has arrived). Do not push unless I ask.
```

**Pushed** yes (commit 0cc83c4 "Add on-top sign-in window and watchdog (Session 6)")

## Session 4: Tracking engine (2026-12-10)

**Before starting:** git was clean and in sync with `origin/main`; nothing was waiting to be pushed. Q19 confirmed with the user: the proposed default, full URLs (as today). The local-storage decision is still pending, so the work stayed desktop-first: new record fields in `packages/shared` and the desktop queue, no new Firebase collections, and no Cloud Functions changes.

### What was built
- **Activity level (Q4: active seconds per minute):** once a second the app asks Windows whether there was any keyboard or mouse input in the last second. There is no keyboard hook, and keys are never seen or counted. Every app, website and call record now carries `activeSec` (seconds with input) and `activeMinutes` (seconds with input in each minute). Nothing is counted while idle, paused or signed out, and the numbers stay correct when a record is split into 10-minute pieces or at midnight. Code: `apps/desktop/src/main/trackers/activitySampler.ts`, `SessionManager.onInputSample`.
- **Microphone-in-use calls:** every 5 s the call detector reads the Windows microphone usage list (`CapabilityAccessManager\ConsentStore\microphone`, through `reg.exe`). When a program is using the microphone and no Zoom/RingCentral window or extension already shows a call, a call is recorded with `detectedBy: 'microphone'`. Zoom and RingCentral keep their provider; anything else (Teams, a browser, WhatsApp...) is provider `'other'` with the program's friendly name in `app`. Only the exe or package name is kept, never the full path, which would contain the Windows user name. Excluded apps and this app are ignored, including Store apps such as new Teams (`msteams`, matched to `ms-teams.exe`). Microphone-only calls do **not** stop idle yet: that exemption needs the admin cap in Session 5. Code: `trackers/microphone.ts`, `trackers/callDetector.ts`.
- **Internet connectivity periods:** every 15 s the app checks that the backend (Firestore for now) answers. Two failed checks in a row count as an outage, dated from the first failure. Waking from sleep gets a 45 s grace period. An outage writes an `internet_lost` event when it starts and an `internet_outage` period (start, end, duration, how it ended) when the connection is back, or when tracking is paused, stopped or quit while offline. Nothing is recorded while paused. When the connection returns, the queue uploads at once. Code: `trackers/connectivity.ts`, `trackers/internetProbe.ts`, `SessionManager.onConnectivity`.
- **Admin web, Person page:** new "Activity level" stat; a green "Input" lane on the day timeline (darker = more input in that minute); an Activity % column on the Timeline tab; calls show the program name and "Microphone in use"; a new **Internet outages** card (lost, back, duration, how it ended, total offline); amber outage marks on the Events lane; extra CSV columns (active seconds, activity level %, program). Existing layout and columns are unchanged; the new columns are added at the end.
- **Admin web, Reports:** "Activity level" stat for one person, an Activity column in the per-day and per-person tables, and an "activity level %" column at the end of all three CSVs. It is worked out from the raw activity records (app and browser time only, since calls run alongside them). Days from before Session 4 show "-".
- **Titles, URLs and per-app exclusion verified:** tests show that full URLs and page titles are recorded by default (Q19) along with every window title, and that an excluded app leaves no app log, no activity and no title anywhere in the queue. An excluded browser is ignored even when the extension reports its tab, and an exclusion added while the app is in front stops its record at once. One fix: the app used to read an excluded browser's address bar (without storing it); it no longer reads it at all.
- **Shared code:** new fields in `packages/shared/src/types.ts` (`activeSec`, `activeMinutes`, `CallRecord.app`, provider `'other'`, `detectedBy: 'microphone'`, `internet_lost` / `internet_outage`, `LiveStatus.online`). New helpers in `packages/shared/src/tracking.ts` (activity %, call labels, outage list) used by the admin web and the desktop dashboard.
- **Firestore rules:** calls may now have provider `'other'`, and `app_events` may now be `internet_lost` or `internet_outage`. Test cases added to `tests/rules/firestore.rules.test.mjs`. No new collections.
- **Consent text:** now mentions the activity level ("which keys you press and what you type are never recorded"), microphone use by other programs with the program's name, and internet drops. `CONSENT_VERSION` raised from 2 to 3.
- **Manual test checklist:** `docs/manual-tests/session-4-tracking-engine.md` (activity level, microphone calls, outages, titles/URLs/exclusion).

### Results
- `npm test`: pass (81 tests, 27 of them new).
- `npm run typecheck`: pass (desktop, admin web, functions).
- `npm run test:rules`: **not run.** `firestore.rules` changed, but the Firestore emulator needs Java 11 or newer and this PC still has Java 8. The new rules cases (and the Session 6 one) have never been run.
- `npm run build:desktop`: builds.
- The microphone parser was checked against the real registry output of this PC (Teams, WhatsApp and Sound Recorder entries). No live call, Wi-Fi drop or sleep test was done: see the manual checklist.

### Differences from the plan
- **Consent text changed now, not in Session 11:** the plan left the final consent text (activity level, microphone) to S11. The app now records both, and employees, some on personal PCs, must be told what is recorded, so the text was updated and `CONSENT_VERSION` raised to 3. Everyone sees the notice once more; S11 still writes the final text.
- **Microphone calls don't stop idle yet:** the plan says "S4 detect, S5 exempt". Treating microphone calls like Zoom windows would have exempted them from idle with no cap, so they are recorded but leave idle alone until the capped exemption in S5.
- **Outages as a start event plus a period:** the plan said "connectivity lost/restored". One `internet_lost` event at the start plus one `internet_outage` period at the end gives the outage view full periods, and still shows outages whose end was never recorded (app killed while offline). It also lets a pause or sign-out end the period honestly ("Still offline when tracking was paused") instead of claiming the connection came back.
- **Connectivity means "the backend answers", not "the network adapter is up":** the app checks the Firestore host (any HTTP answer counts). That is what matters for syncing, and it is one constant to change to the company server in Session 3.
- **No Cloud Functions change:** daily summaries were not given an activity total. Reports already work from the raw activity records, so the server summaries in S2 will add it instead.

### Still open (added to PLAN.md)
- **Deploy the rules before the Session 4 desktop build goes out** (`npm run deploy:rules`). Older rules refuse microphone calls and outage events, and the desktop sync drops refused records as "already saved", so they would be lost.
- Run the Session 4 manual checklist on Windows, especially B6: a program that crashes during a call must not leave a microphone call open.
- Install Java 11+ so the rules tests (S6 and S4 cases) can run.
- Backend carry-over: S1 schema fields (`active_sec`, `active_minutes`, `calls.app`, provider `'other'`, internet events); S2 summaries add input seconds; S3 points the connectivity check at the server.
- Session 5: the capped microphone exemption (`isMicCall` in `sessionManager.ts`), the "activity level on/off" setting must stop the sampler, and the Sessions tab includes the internet events.
- Store apps other than Teams/WhatsApp may need exe-name aliases for exclusion (`PACKAGE_EXES`).

### Next session prompt
```
Run Session 5 from docs/PLAN.md (Timer, breaks, automatic logoff and session audit).
Follow CLAUDE.md: first read docs/PLAN.md and docs/SESSION_LOG.md, run git fetch
and git status, and tell me if anything is waiting to be pushed.
The local-storage decision is still pending (see the status note in PLAN.md
section 6): keep this session desktop-first, put new record shapes in
packages/shared and the desktop queue, use today's Firebase only where needed,
and don't add new Firebase collections unless you ask me first (the session
audit and devices list may need one: ask before adding it).
Confirm Q3, Q5 and Q13 with me (use the proposed defaults if I don't answer) and
implement the Session 5 checklist: timer window with Pause (reason) / Resume /
Stop-Sign Out, idle engine with the topmost warning window (built like the S6
reminder windows) and Still here, idle time discarded, immediate logoff on
lock/sleep/user switch, the capped microphone exemption (S4 left microphone
calls out of the idle rules: isMicCall in sessionManager.ts), flush before every
logoff, session events with device, admin Sessions tab (including the S4
internet events), the new admin settings (incl. activity level on/off), remote
end session and devices per user, and idle engine tests with a fake clock.
At the end: run tests and typecheck (and test:rules if firestore.rules changed),
show the session summary, record it in docs/SESSION_LOG.md, update docs/PLAN.md,
and give me the next session's prompt (Session 7 if the 2C login API has
arrived, otherwise ask me). Do not push unless I ask.
```

**Pushed** yes (commit "Add activity level, mic calls and outage tracking (Session 4)")

## Session 5: Timer, breaks, automatic logoff and session audit (2026-12-10)

**Before starting:** git was clean and in sync with `origin/main`; nothing was waiting to be pushed. Confirmed with the user, all as the proposed defaults: Q3 (break reasons Break, Lunch, Meeting (offline), Other; admin-editable), Q5 (track outside work hours, marked "after hours" in reports), Q13 (60 s warning, 120 min call cap). Storage: the user approved doing this **without a new Firebase collection**: session events go in `app_events`, devices are a map on `users/{uid}`, and only Cloud Functions write the remote end-session request and the revoked-computers list. The local-storage decision is still pending, so the work stayed desktop-first.

### What was built
- **Timer window (replaces the dashboard and the Settings page):** a small window with "Worked today" (time signed in and not idle or paused, on this computer; it continues after a sign-out the same day, starts from zero at midnight and for another user), "Signed in at …", break total, what is being tracked, **Pause…** (pick a break reason; the pause lasts until **Resume**), and **Stop / Sign out** with a confirmation (the EOD form is added here in S8). It also has "My sessions today" (the employee's own sign-ins, sign-outs, pauses and outages), upload status, version and log files. The tray menu offers the break reasons too. Timed pauses (15/30/60 min) are gone. Code: `renderer/src/pages/Timer.tsx`, `main/dayTimer.ts`.
- **Idle engine (one engine for idle, warning and sign-out):** polls Windows idle time every second. At the admin idle time it marks the session idle from the last input and shows the "Are you still there?" warning with a countdown. Any input or **Still here** ends the warning; the idle stretch stays recorded as idle and is not counted as work. When the countdown ends, the session is signed out and the idle time is discarded (no idle record; the session is cut back to the last input). A call (Zoom, RingCentral, or any program using the microphone) postpones the warning for up to the admin cap after the last input, and that time counts as work. Locking the screen (also what Windows does on a user switch) and sleep sign out at once, even while paused. Nothing happens while paused otherwise. Code: `main/idleEngine.ts` (replaces `trackers/idleMonitor.ts`).
- **Warning window:** a small frameless window on top of every monitor, hidden from screen capture, re-asserted every 3 s, following monitors being plugged in or removed. It is built like the S6 reminder windows. The window under the mouse gets focus so Enter answers; screen readers hear the countdown at 60/30/10 s. The page loads without Firebase. Code: `main/warningGuard.ts`, `renderer/src/Warning.tsx`.
- **Every sign-out goes one way, and works offline:** Stop / Sign out, timeout, lock, sleep, Windows shutting down, admin end-session and removed computer all go through `endSession` in main. Open records are closed into the encrypted queue and the queue is written to disk at once (synchronously, so sleep and shutdown don't lose it). The renderer then uploads for up to 8 s, marks the user offline with the reason, and signs out; the S6 sign-in guard takes over. The sign-in window explains automatic and remote sign-outs ("You were signed out after 5 minutes without keyboard or mouse input…").
- **Session events with the computer:** every `app_events` row now has `deviceId` (random, kept in the app-data folder; `main/device.ts`) and `deviceName` (Windows computer name). New event types: `session_timeout` (a period from the last input to the sign-out, so admins see how much idle time was discarded), `session_locked`, `session_sleep`, `session_os_logoff`, `session_ended_remotely`, `device_revoked`. Labels and filter groups are shared in `packages/shared/src/sessions.ts`.
- **Admin Sessions page (new):** sign-ins, sign-outs with their reason, app closed / killed and the S4 internet lost / outage events, for a date range. It has filters for person, kind and computer, counts, employee or admin time zone, and CSV export.
- **Admin Person page:** **End session** (every computer) and a **Computers** card (last seen, first seen, app version) with **End session here**, **Remove** and **Allow again**. A removed computer signs out at once and can't be used to sign in until allowed again. The App events tab and CSV show the computer. Remote actions are Cloud Functions (`endUserSession`, `setDeviceRevoked`) and are written to the audit log.
- **Admin Settings:** activity level on/off (off stops the activity sampler and leaves `activeSec` off records), warning length (15–300 s), how long calls postpone sign-out (0–480 min), break reasons. Team page shows "On a break: Lunch" and the sign-out reason. Users page shows each person's number of computers. Alerts: new **Signed out for inactivity** alert (work hours only), from the existing `onAppEventCreated` trigger.
- **Reports (Q5):** "After hours" stat for one person, a column in both tables, and an "after hours (h)" column at the end of all three CSVs. It counts app and browser time outside the work hours in Settings (`afterHoursSec` in `packages/shared/src/sessions.ts`).
- **Firestore:** rules accept the six new event types and stop users from changing `endSession` or `revokedDevices` on their own profile. A new `app_events (userId, day)` index serves the Sessions page. Rules test cases were added. No new collections.
- **Consent text:** now says the timer starts at sign-in, explains the "Still here?" warning and automatic sign-out (and that the computer itself is never locked), and says the computer name is recorded. `CONSENT_VERSION` raised from 3 to 4.
- **Manual test checklist:** `docs/manual-tests/session-5-timer-idle-logoff.md` (timer, warning and timeout, calls with the cap, lock/sleep/user switch, offline sign-out, admin pages).

### Results
- `npm test`: pass (118 tests, 38 of them new: 13 idle engine with a fake clock, 9 Session 5 session manager, 4 warning window, 2 device id, 8 shared session/after-hours helpers, 2 alert texts; 2 Session 4 tests removed because their behaviour changed on purpose).
- `npm run typecheck`: pass (desktop, admin web, functions).
- `npm run test:rules`: **not run.** `firestore.rules` changed, but `firebase` is not installed and this PC still has Java 8 (the emulator needs Java 11+). The S4, S5 and S6 rules cases have never been run.
- `npm run build:desktop`: builds; the warning window loads a 2.7 kB chunk without Firebase.
- Nothing was tried on real hardware (lock, sleep, multi-monitor, calls): see the manual checklist.

### Differences from the plan
- **The call cap applies to every call, and lives in the idle engine:** the plan put the cap on microphone calls in `sessionManager.ts` (`isMicCall`). Zoom and RingCentral windows used to keep a session out of idle forever, so a meeting window left open would never sign anyone out. Now one rule covers all calls (default 120 min after the last input), and `isMicCall` is gone.
- **"Still here" keeps the idle stretch as idle:** the plan says idle time is discarded at logoff. That is done. When the person answers the warning instead, the minutes without input stay recorded as idle (as before) and are not counted on the timer.
- **User switch shows as "screen locked":** Windows locks the session before switching users and Electron gives no separate event, so user switches are recorded as `session_locked`. Lid close counts as sleep or lock, depending on the Windows power settings.
- **No timed pauses:** the old 15/30/60-minute pause options were replaced by "pause with a reason until Resume" (Q3).
- **Desktop "start with Windows" switch removed** together with the Settings page: the admin setting (on by default) enforces it.
- **Inactivity alert = "signed out for inactivity" during work hours.** Broader inactivity alerts in work hours stay in S10.
- **Consent changed now (version 4):** the computer name is newly recorded and employees must be told about automatic sign-out. Everyone sees the notice once more.
- **Extra: computers count on the Users page**, and "removed computer" includes **Allow again**.

### Still open (added to PLAN.md)
- **Deploy before the S5 desktop build goes out:** `npm run deploy:rules` (event types, protected fields, new index) and `npm run deploy:functions` (end session, remove computer, inactivity alert). Older rules refuse the new sign-out events and the sync would drop them.
- Run the S5 manual checklist on Windows (with S4 and S6): planned as **Session T**.
- Install Java 11+ and the Firebase CLI so the rules tests (S4, S5, S6 cases) can run.
- Records of a signed-out user wait in the queue until that user signs in again on that PC; S3 could upload them with a device token.
- Backend carry-over: device fields and new event types (or a `session_events` table), a `devices` table, end-session requests, the `inactive_logoff` alert on ingest, after-hours seconds in summaries.
- Remove the now-unused `recharts` dependency from the desktop app.
- Next session: the 2C login API has not arrived and the storage decision is pending, so the user chose a hardware test and deployment session (Session T) over Session 7.

### Next session prompt
```
Run Session T from docs/PLAN.md (Hardware tests and deployment).
Follow CLAUDE.md: first read docs/PLAN.md and docs/SESSION_LOG.md, run git fetch
and git status, and tell me if anything is waiting to be pushed.
The local-storage decision and the 2C login API are still pending, so stay
inside the S4-S6 scope: no new features and no new Firebase collections.
1. Help me install Java 11+ and the Firebase CLI, then run npm run test:rules
   and fix any failing rules or test cases (S4, S5 and S6 cases have never run).
2. Walk me through deploying the rules, indexes and Cloud Functions to
   desktop-activity (npm run deploy:rules, npm run deploy:functions); confirm
   with me before each deploy.
3. Build the installer (npm run dist:desktop) and guide me through the manual
   checklists in docs/manual-tests/ (session-6, session-4, session-5) on real
   Windows PCs; record each result in the files and fix what fails.
At the end: run tests and typecheck (and test:rules), show the session summary,
record it in docs/SESSION_LOG.md, update docs/PLAN.md, and give me the next
session's prompt (Session 7 if the 2C login API has arrived, Session 1 if the
storage decision has arrived, otherwise ask me). Do not push unless I ask.
```

**Pushed** yes (commit 7c1406e "Add timer window, idle sign-out and session audit (Session 5)")

## Session T: Hardware tests and deployment (2026-12-10)

**Before starting:** `main` was in sync with `origin/main`. One uncommitted line was waiting in `docs/SESSION_LOG.md` (Session 5 marked as pushed). The user asked to push it first: commit 089955f "Record Session 5 push in session log". The user chose winget (Temurin JDK 21) and `npm install -g firebase-tools` for the toolchain.

### What was built
- **Toolchain:** Temurin JDK 21.0.13 (winget, per-machine; needed a UAC approval) and firebase-tools 15.39.0 (global npm). Java 8 is still installed; `npm run test:rules` needs `JAVA_HOME` / PATH pointing at JDK 21 in a new terminal.
- **Rules tests run for the first time since Session 6:** 11/11 pass, including the S4, S5 and S6 cases. The rules needed no change. The `test:rules` script was fixed: Node 22+ treats `node --test tests/rules/` as a file, so it now uses `tests/rules/*.test.mjs` (`package.json`, comment in the test file).
- **Deployed to `desktop-activity`:** the S5 Firestore rules and indexes (`npm run deploy:rules`, confirmed by the user). S5 sign-out events are now accepted. The new `app_events (userId, day)` index builds in the background.
- **Cloud Functions not deployed:** `npm run deploy:functions` stopped because `desktop-activity` is on the Spark plan (Functions need Blaze). The CLI also showed the Functions APIs had never been enabled, so **no Cloud Functions were ever deployed there**. On the live project, user management, summaries, alerts, audit log, offline marking, cleanup and the S5 remote actions have never worked. The user chose not to upgrade.
- **Direction change: local-only desktop app.** The user described the target use. The employee signs in with 2C credentials on a remote PC and works until sign-out. Before signing out, they get an EOD report filled in by the system, which they can edit freely (add or remove anything) and save to a local drive. The app keeps its own record of the day and every saved EOD version. PHI in the EOD is accepted (internal use). Changes:
  - `docs/PLAN.md`: new direction note and decisions (data on each PC, EOD, admin portal parked, settings file, 2C login from the desktop).
  - Sections 2 and 3 parked; a proposed on-PC store added to section 3.
  - New **Session L (local-only mode)**; S7, S8, S10 and S11 rewritten for local-only; S1–S3 and S9 parked.
  - Questions Q20–Q24 added; risks updated (PHI in EOD files, EOD as the employee's document, data lost with the PC).
  - `CLAUDE.md` project facts updated.
- **On-PC storage proposal (for Session L):**
  - An embedded encrypted SQLite file per Windows user: SQLCipher via `better-sqlite3-multiple-ciphers`, with the key protected by DPAPI through `safeStorage`. No database server, nothing to install.
  - Tables mirror today's collections, plus `eod_reports` versions and `local_users`.
  - Append-only, with a retention cleanup; the current `queue.json` is imported once.
  - Settings come from `C:\ProgramData\Activity Monitor Pro\settings.json`.
- **Installer built:** `apps/desktop/release/ActivityMonitorPro-Setup-0.2.0.exe` (unsigned).

### Results
- `npm test`: pass (118 tests, no new ones).
- `npm run typecheck`: pass (desktop, admin web, functions).
- `npm run test:rules`: pass (11/11), JDK 21 + firebase-tools 15.39. firebase-tools warns that v16 will need Java 25.
- `npm run deploy:rules`: done. `npm run deploy:functions`: refused (Spark plan).
- **Manual checklists: not completed, results discarded.** The user reported S6 A1–A9 pass, then C1–C3 (window covered by full-screen apps), D1 (Snagit captured the sign-in window) and F2 (password not cleared) fail. A check showed the installed app was a **pre-Session 6 build from 16:23**:
  - `app.asar` didn't match today's build and had no guard code
  - the app log had no `[guard]` lines
  - while signed out, the window had display affinity 0 and no topmost flag

  The Session T installer had not replaced it, probably because the old app was running and both builds are 0.2.0. The features that "failed" aren't in that build. The user chose to move the manual tests to open items.

### Differences from the plan
- **Cloud Functions deploy dropped:** the Spark plan blocks it, and Firebase is removed in Session L, so there was no Blaze upgrade.
- **Manual hardware tests not done:** moved to open items, best run on the local-only build after Session L.
- **Plan direction changed mid-session (user decision):** local-only desktop app instead of a central server. This went beyond the "no new features" scope only as plan text; no code was changed for it.
- **Extra:** the `test:rules` script fix (Node 24).

### Still open (added to PLAN.md)
- Manual hardware tests (S6, S4, S5). First make sure the current build is really installed: quit all app processes, check `app.asar` and the `[guard]` log lines. Retest C1, D1 and F2 first. Admin and Cloud Functions steps are N/A.
- Give test builds their own version number, so a stale install is noticed.
- Questions for Session L: Q21 (who writes the settings file), Q22 (update channel), Q23 (how long data stays on the PC). For S8: Q24 (can the EOD be skipped). For S7: Q20 (can the desktop call the 2C login API directly).
- No Cloud Functions on `desktop-activity`: the live admin features listed above don't work until Firebase is removed. Accepted.

### Next session prompt
```
Run Session L from docs/PLAN.md (Local-only mode).
Follow CLAUDE.md: first read docs/PLAN.md and docs/SESSION_LOG.md, run git fetch
and git status, and tell me if anything is waiting to be pushed.
Direction (decided in Session T): local-only desktop app, no central database.
Before coding, confirm with me Q21 (settings file), Q22 (update channel) and
Q23 (how long data stays on the PC), using the proposed defaults if I agree,
and confirm the on-PC storage choice (encrypted SQLite, PLAN.md section 3).
1. Replace the Firebase upload with the local encrypted store (import the
   current queue once); records stay on the PC, per Windows user.
2. Read settings from the settings file instead of settings/main.
3. Add a temporary local sign-in until the 2C login API arrives (Session 7),
   keeping the S6 sign-in window, consent and the S5 sign-out flow.
4. Remove Firebase (auth, sync, rules, functions, hosting) and apps/admin-web,
   and the S5 remote end-session / removed-computer handling in the desktop.
5. Set up the new update channel and give the build its own version number.
6. "My sessions today" in the timer window reads the local store.
Keep the S4-S6 behaviour unchanged and their tests passing. The EOD report is
Session 8, not this one.
At the end: run tests and typecheck, show the session summary, record it in
docs/SESSION_LOG.md, update docs/PLAN.md, and give me the next session's
prompt (Session 8). Do not push unless I ask.
```

**Pushed** yes (commit 348b556 "Run rules tests, deploy rules, plan local-only app (Session T)")

## Client-Session 1 (Dev 2, desktop): Server client and login (2026-12-14)

**Branch:** `client-session-1-server-login` (new, from `main` at 5bdf264)

**Before starting:** `main` was clean and in sync with `origin/main`; nothing was waiting to be pushed or pulled. Dev 1 had not pushed `packages/shared/src/api.ts` and `records.ts` yet (still the case at the end of the session), so the desktop was built against `docs/API_CONTRACT.md` (draft 1) with a local mock API. The user chose a new branch.

### What was built
- **Install config (Q28):** the app reads the client key and server address from `C:\ProgramData\Activity Monitor Pro\client.json` (`{ "clientKey": "…", "baseUrl": "https://…/api/v1" }`, BOM allowed). If the file is missing, a first-start screen asks for the key once. The key is checked with the server before it is saved. It is saved to ProgramData, or to the user's `%APPDATA%\Activity Monitor Pro` if ProgramData can't be written; the newer file wins. HTTPS is required (except localhost, for the mock). Dev builds keep their "ProgramData" file in their own app-data folder, so a dev key never reaches the real one. Code: `apps/desktop/src/main/server/clientConfig.ts`.
- **API client in the main process:** `X-Client-Key` and `X-App-Version` on every request and `Authorization: Bearer` after sign-in. The contract's error body becomes an `ApiError` with the code. An access token about to expire is refreshed before the call. `token_expired` → one refresh (shared by calls made at the same time), then one retry. A refused refresh token ends the server session. It uses Electron's `net.fetch` (Windows proxy settings and certificate store). Tokens, passwords and the key are never logged. Code: `apps/desktop/src/main/server/apiClient.ts`.
- **Organization from the server:** `GET /client/config` on every start loads the organization (name, username label) and its settings (merged over the defaults; changes reach the running trackers). They are cached in `org.json` for offline starts. First start offline: a "Can't reach the server" screen that retries every 30 s. Unknown or revoked key: a "This computer is not set up for an organization" screen with **Try again** and **Enter a new key**, and no tracking (a signed-in session is ended). Code: `apps/desktop/src/main/server/serverSession.ts`, `renderer/src/pages/Setup.tsx`.
- **Sign-in through `POST /auth/login`:** the Session 6 sign-in window is kept (on top, hidden from capture, accessibility, wrong password clears and refocuses). It now asks for the organization's username ("2C Health username") and sends device id, computer name, app version and time zone. The password goes renderer → main → server only. The API errors (`invalid_credentials`, `user_disabled`, `upstream_unavailable`, `rate_limited` with Retry-After, unreachable) become plain messages (`server/messages.ts`). "Forgot password" was removed (passwords belong to the organization).
- **Tokens with DPAPI:** access and refresh tokens, the user and the issuing server are kept in `session.bin`, encrypted with `safeStorage`. Without DPAPI they are kept in memory only, never in plain text. After a restart (watchdog, crash, update) the employee is still signed in, also offline, as with Firebase before. A stored sign-in is dropped when its refresh token expired or the server address changed. Code: `server/tokenStore.ts`.
- **Consent:** `POST /me/consent` with `CONSENT_VERSION` (4); a `consent_accepted` event is queued for the user. Tracking starts only when the user from the server has accepted the current version. Main now checks this itself: `tracking:start` takes no user id or settings from the renderer any more.
- **Sign-out (Session 5 flow kept):** every sign-out (Stop / Sign out, timeout, lock, sleep, Windows logoff, server-ended) still goes through `endSession` in main: records closed into the encrypted queue and saved at once. Then the stored tokens are deleted synchronously and `POST /auth/logout` is sent with the `SessionEndReason` (best effort; offline the local sign-out still happens).
- **"My sessions today":** read from Firestore before. Now main keeps today's session events from the records it queues (`main/sessionsToday.ts`, `sessions-today.json`), so the list works offline and without an upload.
- **Renderer without Firebase:** `auth.tsx`, `App.tsx`, `Login.tsx`, `Consent.tsx` and `Timer.tsx` use the state from main (`server:state` IPC; shapes in `apps/desktop/src/common/serverState.ts`). `renderer/src/sync.ts` (Firebase upload and heartbeat) was deleted. The remote end-session and removed-computer checks (Firestore profile) went with it, as planned for the MVP.
- **Contract copy:** `apps/desktop/src/common/contract.ts` holds the request/response shapes of draft 1, to be replaced by `@shared` imports when Dev 1's contract files land.
- **Mock API (dev only, not shipped):** `npm run mock-api -w apps/desktop` → `http://127.0.0.1:4010/api/v1` (the dev build's default). Key `dev-client-key` (`revoked-client-key` → revoked), password `password`, special usernames `disabled`, `upstream`, `ratelimit`. Short access tokens (120 s) so refresh is exercised.

### Results
- `npm test`: pass (172 tests, 54 new: 15 API client, 10 install config, 22 server session, 4 token store, 3 sessions today). The 118 Session 4–6 tests pass unchanged.
- `npm run typecheck`: pass (desktop, admin web, functions).
- `npm run test:server-db`: not run (server track; doesn't exist yet). `npm run test:rules`: not run (no rules change).
- `npm run build:desktop`: builds; the renderer bundle no longer contains Firebase.
- **Run against the mock API:**
  - `ServerSession` end to end: wrong and revoked key, the right key, sign-in errors, sign-in, restart still signed in, consent, refresh, logout with the reason.
  - The real Electron app, driven through DevTools with the guard off: setup screen → wrong key message → sign-in page with "2C Health username" → wrong password (field cleared, focus back) → consent → timer ("Jane Doe", tracking, "My sessions today (1)") → Pause (Lunch) → Resume → Stop / Sign out → sign-in page.
  - The mock saw `POST /auth/logout` with reason `signed_out`, and `session.bin` was deleted.
  - The app log has no key, token or password.

### Differences from the plan
- **Built against the contract, not the contract files:** Dev 1's `api.ts` / `records.ts` were not on `origin/main`. Desktop-only copy in `apps/desktop/src/common/contract.ts`; nothing in Dev 1's files was touched.
- **Upload and heartbeat stop until Client-Session 2:** server sign-in removes the Firebase user, so the Firebase upload can't run. Records wait in the encrypted queue. The renderer flush on quit/update was removed too; Client-Session 2 adds the upload in main.
- **Remote end-session and removed-computer handling removed now** (plan: Client-Session 2): they read the Firestore profile, which no longer exists after a server sign-in.
- **Extras:** the "Can't reach the server" first-start screen, **Enter a new key** on the not-set-up screen (lets IT fix a revoked key without reinstalling), and "My sessions today" kept locally.
- **Server-ended sessions use the reason `remote`:** a refused refresh token, or a refused key while signed in, ends tracking like an admin end. To agree with Dev 1 (open items).

### Still open (added to PLAN.md)
- Switch to `@shared` contract files when Dev 1 pushes them; delete `common/contract.ts`.
- Client-Session 2: upload before `server.logout` (and on quit/update) while the token works; drop records queued under old Firebase user ids.
- Agree with Dev 1: the `SessionEndReason` for server-ended sessions, and what `consentVersion` in `/client/config` means.
- `PRODUCTION_API_BASE_URL` is empty until DevOps 1 gives the URL; the installer writes `client.json` (Client-Session 4).
- Test 1: first-start key screen, sign-in errors, restart while signed in, every sign-out reaching the server, proxy PCs.

### Next session prompt
```
Run Client-Session 2 from docs/PLAN.md (Dev 2, desktop track): Upload and Firebase removal.
Follow CLAUDE.md: first read docs/PLAN.md, docs/tracks/DEV2_DESKTOP.md,
docs/API_CONTRACT.md and the latest docs/SESSION_LOG.md entries (both tracks),
run git fetch and git status, tell me if anything is waiting to be pushed or
pulled, and ask me whether to use a new branch or continue on the current one.
Client-Session 1 is on branch client-session-1-server-login: check whether it
was merged into main.
If Dev 1 has pushed packages/shared/src/api.ts and records.ts, switch the desktop
to them and delete apps/desktop/src/common/contract.ts; report any difference
from what the desktop expects. Otherwise keep using the contract copy and the mock.
1. Upload in the main process: the encrypted queue sends batches of up to 500 to
   POST /ingest every syncIntervalSec, through the Client-Session 1 API client;
   accepted and duplicate ids leave the queue, rejected ones are logged and
   dropped; retry later on any other response; offline-safe.
2. Before every sign-out (and before quit / update): upload for a few seconds
   while the token still works, then server.logout(reason) as today. Drop records
   queued under old Firebase user ids.
3. POST /me/heartbeat every 60 s and on state changes; when settingsVersion goes
   up, GET /me/settings and apply it. Point the connectivity probe at the server.
4. Remove Firebase from the desktop (firebase and recharts dependencies), and
   functions/, tests/rules/, firebase.json, firestore.rules,
   firestore.indexes.json, the functions include in vitest.config.ts and the
   functions/Firebase scripts in the root package.json (not apps/admin-web, not
   the Firestore types in packages/shared/src/types.ts: Dev 1 owns those).
Extend apps/desktop/scripts/mock-api.mjs with /ingest, /me/heartbeat and
/me/settings. Keep the Session 4-6 and Client-Session 1 behaviour and tests passing.
At the end: run tests and typecheck, show the session summary, record it in
docs/SESSION_LOG.md, tick Client-Session 2 in docs/PLAN.md, give me the prompt for
Client-Session 3, and ask me whether to commit and push. Do not push before I say yes.
```

**Pushed** yes, to branch `client-session-1-server-login` ("Add server sign-in and client-key setup (Client-Session 1)")

## Client-Session 2 (Dev 2, desktop): Upload and Firebase removal (2026-12-14)

**Branch:** `client-session-2-upload` (new, from `client-session-1-server-login` at 3f8ab26)

**Before starting:** the working tree was clean and `client-session-1-server-login` matched its origin; nothing was waiting to be pushed. `origin/main` had no new commits (still 5bdf264), so nothing needed pulling. Client-Session 1 is **not merged into `main`**. Dev 1 had pushed nothing yet: no server branch, no `packages/shared/src/api.ts` / `records.ts`, no server-track log entry. So the desktop kept using `apps/desktop/src/common/contract.ts` and the mock API. The user chose a new branch from Client-Session 1.

### What was built
- **Upload in the main process** (`apps/desktop/src/main/server/uploader.ts`):
  - **What it sends:** the encrypted queue goes to `POST /ingest` in batches of up to 500, through the Client-Session 1 API client. It runs right after sign-in, then every `syncIntervalSec` (kept between 15 s and 1 h). It also runs early when 50 or more records are waiting, or when the internet is back, at most every 10 s.
  - **What leaves the queue:** accepted and duplicate ids. Rejected ids are logged with id, collection and code only (records may hold patient data) and dropped. Ids the answer doesn't mention stay queued.
  - **Failures:** any other answer keeps everything for the next run, and the timer window shows "Upload problem: …". `rate_limited` waits for `Retry-After`.
  - **Limits:** one run at a time, at most 10 batches per run. Only the signed-in user's records are sent; other users' records wait for them (`QueueItem.uid` stays local).
- **Upload before every sign-out, quit and update:**
  - **Order:** the stored tokens are still deleted synchronously first, so a crash or shutdown can't leave anyone signed in. The pair stays in memory only for the last upload: at most 5 s for the queue plus an "offline" heartbeat. Then `server.logout(reason)` as before. A token refreshed during that time is kept in memory only.
  - **Right user's token:** uploads name the user whose records they carry (`ServerSession.tokensFor(userId)`, `TokenSource` in `apiClient.ts`). A refresh or retry never sends one employee's records with another's token, even if someone signs in during the sign-out.
  - **Quit and update:** they upload the same way before closing; the employee stays signed in.
- **Old Firebase records dropped:** once per Windows user after the update, records queued under Firebase user ids (28 letters and digits) are dropped (Q11). This happens after the `app_killed` check, and a marker file stops it from running again (`main/legacyRecords.ts`).
- **Heartbeat** (`server/heartbeat.ts`): `POST /me/heartbeat` every 60 s while signed in, and 1 s after a change of tracking state or pause reason. Status is active / idle / paused, or offline when not tracking, with the current activity, pause reason and session start. At sign-out the last beat says "offline". Failures are logged once per streak.
- **Settings from the server:** when the heartbeat's `settingsVersion` is newer than the desktop's, `GET /me/settings`. The new settings are cached in `org.json` and applied to the running trackers (`ServerSession.checkSettingsVersion`), one call at a time, retried with the next heartbeat after a failure.
- **Connectivity probe → the server:** `HEAD` on the API base URL from the install config. Any HTTP answer counts, no key or token is sent (`trackers/internetProbe.ts`).
- **Queue saves made safe:** background saves now run one after another, and an older save never overwrites a newer synchronous one. Before, a timer save and the quit save could collide on the same temp file and cause an unhandled rejection (`main/queue.ts`).
- **Renderer upload IPC removed:** `queue:take/ack/release`, `sync:report` and `queue:ready` are gone from main and the preload; main owns the upload.
- **Firebase removed:**
  - **Desktop:** the `firebase` and `recharts` dependencies, the renderer's `.env` loading and the Firebase hosts in the renderer CSP; `packages/shared/src/firebase.ts` (unused since Client-Session 1).
  - **Repo:** `functions/`, `tests/rules/`, `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `.firebaserc`, `.env.example` and `scripts/stage-updates.mjs`.
  - **Root config:** the `functions` include in `vitest.config.ts`; in the root `package.json`, the functions build in `typecheck`, `test:rules`, `deploy:rules`, `deploy:functions`, `deploy:admin` and `emulators`, and the `@firebase/rules-unit-testing` dev dependency.
  - **Not touched:** `apps/admin-web` and the Firestore types in `packages/shared/src/types.ts`.
- **Mock API** (`apps/desktop/scripts/mock-api.mjs`):
  - **New routes:** `POST /ingest` (ids remembered, so a resend is a duplicate; unknown collection or missing data is rejected), `POST /me/heartbeat` and `GET /me/settings`.
  - **Dev helpers:** `PATCH /api/v1/dev/settings` (merge and bump the version) and `PUT /api/v1/dev/ingest-status` (force an error).
  - **Probe:** `HEAD` requests get 204 and are not logged.

### Results
- `npm test`: pass (202 tests). 38 new: 15 uploader, 7 heartbeat, 9 server session (sign-out order, `tokensFor`, settings), 4 API client, 3 legacy records. The 8 Cloud Functions tests went with `functions/`. The Session 4–6 and Client-Session 1 tests pass unchanged.
- `npm run typecheck`: pass (desktop, admin web; the functions build is gone).
- `npm run test:server-db`: not run (server track). `npm run test:rules`: removed in this session.
- `npm run build:desktop`: builds; the only Firebase mention left in the bundle is the drop log line.
- **Against the mock API (a scratch end-to-end run, not committed):**
  - **Upload:** 1,201 records went as batches of 500, 500 and 200. The invalid one was rejected and dropped, a resent id came back as a duplicate, and after a 503 the records stayed and were sent on the next run.
  - **Settings:** the heartbeat reported version 2, which triggered `GET /me/settings` and applied the new settings.
  - **Sign-out:** the local sign-in was removed first; then a refresh with the closing user's token, the last `/ingest`, the "offline" heartbeat and `POST /auth/logout`, in about 20 ms.
- **The real Electron app (dev build, guard off, driven through DevTools):**
  - **Flow:** key screen → sign-in → tracking.
  - **Heartbeats:** active, then paused (Lunch), then active.
  - **Stop / Sign out:** 9 records uploaded, then "offline", then logout `signed_out`; the queue ended empty.
  - **Log:** the app log has no key, token, password, title or URL.

### Differences from the plan
- **Built against the contract copy, not the contract files:** Dev 1's `api.ts` / `records.ts` were still not pushed. The `/ingest`, `/me/heartbeat` and `/me/settings` shapes were added to `apps/desktop/src/common/contract.ts` exactly as in `docs/API_CONTRACT.md`.
- **`firebase` stays as a root dev dependency (types only):** Dev 1's `types.ts` imports Firestore's `Timestamp` type, and the admin-web build resolves it from the root `node_modules`. Removing `firebase` outright would have broken Dev 1's build. The desktop no longer depends on it; Dev 1 removes it with the Firestore types.
- **`deploy:admin` removed too:** it deployed through `firebase.json` (Firebase Hosting), which this session removes. `build:admin` and `dev:admin` stay.
- **No health URL in the contract:** the probe sends `HEAD` to the API base URL. A `GET /health` is proposed to Dev 1.
- **Extras:** the queue save fix, the offline heartbeat at sign-out and quit, and the mock's dev helpers.

### Still open (added to PLAN.md)
- Switch to the `@shared` contract files when Dev 1 pushes them; delete `common/contract.ts`.
- Dev 1: remove the root `firebase` dev dependency with the Firestore types (after Server-Session 4); FYI, the Firebase deploy scripts are gone.
- Agree with Dev 1: `GET /health` for the probe; server user ids never look like Firebase ids; plus the two Client-Session 1 items (`SessionEndReason` for server-ended sessions, meaning of `consentVersion`).
- Client-Session 4: the update feed still points at Firebase Hosting (`desktop-activity.web.app/updates`).
- Test 1: offline upload and recovery, upload before every sign-out / quit / update, settings change reaching the desktop, old Firebase records dropped after upgrading from 0.2.0.
- Test 4: the README is still the Firebase version.

### Next session prompt
```
Run Client-Session 3 from docs/PLAN.md (Dev 2, desktop track): EOD in the desktop (part 1 of 2).
Follow CLAUDE.md: first read docs/PLAN.md, docs/tracks/DEV2_DESKTOP.md,
docs/API_CONTRACT.md and the latest docs/SESSION_LOG.md entries (both tracks),
run git fetch and git status, tell me if anything is waiting to be pushed or
pulled, and ask me whether to use a new branch or continue on the current one.
Client-Sessions 1 and 2 are on branches client-session-1-server-login and
client-session-2-upload: check whether they were merged into main.
If Dev 1 has pushed packages/shared/src/api.ts and records.ts, switch the desktop
to them and delete apps/desktop/src/common/contract.ts; report any difference
from what the desktop expects. Otherwise add the EOD and day shapes to the
contract copy, exactly as in docs/API_CONTRACT.md.
1. EOD editor in the desktop: tasks (title, minutes, notes), roadblocks, plan for
   tomorrow, notes; beside it the day's apps, sites, calls and timeline from
   GET /me/days/{day} plus the records still waiting in the local queue.
2. Save with PUT /me/eod/{day} (baseVersion; every save is a new version). Open any
   of the last 7 days (GET /me/eod?from&to, GET /me/eod/{day}); older days are
   read-only; on version_conflict show the newer version and let the employee merge.
3. Stop / Sign out checks GET /me/eod/{today}; if it is missing, open the editor
   first (the employee can sign out once it is saved); if the server can't be
   reached, say so and let them sign out. Automatic sign-outs (idle, lock, sleep,
   Windows sign-out) never wait for it. No sign-out reason; Pause keeps its reasons.
Extend apps/desktop/scripts/mock-api.mjs with /me/days/{day} and /me/eod*.
Keep the Session 4-6 and Client-Session 1-2 behaviour and tests passing.
At the end: run tests and typecheck, show the session summary, record it in
docs/SESSION_LOG.md, tick what is done of Client-Session 3 in docs/PLAN.md, give me
the prompt for the next session, and ask me whether to commit and push. Do not
push before I say yes.
```

**Pushed** yes, to branch `client-session-2-upload` ("Add queue upload, heartbeat and remove Firebase (Client-Session 2)")

## Client-Session 3 (Dev 2, desktop): EOD editor and sign-out check (2026-12-14)

**Branch:** `client-session-3-eod` (new, from `client-session-2-upload` at 7bf89c3)

**Before starting:**
- **Git:** the working tree was clean and `client-session-2-upload` matched its origin, so nothing was waiting to be pushed. `origin/main` had no new commits (still 5bdf264).
- **Merges:** Client-Sessions 1 and 2 are **not merged into `main`**.
- **Dev 1:** nothing pushed yet: no server branch, no `packages/shared/src/api.ts` / `records.ts`, no server-track log entry. So the EOD and day shapes were added to the desktop's contract copy.
- **Branch:** the user chose a new branch from Client-Session 2.

### What was built
- **Contract copy** (`apps/desktop/src/common/contract.ts`): the day and EOD shapes added exactly as in `docs/API_CONTRACT.md` section 4 and 5:
  - day: `MyDayResponse`, `DayTotals`, `DayApp`, `DaySite`, `DayCall`, `DayTimelineItem`;
  - EOD: `EodContent`, `EodTask`, `EodDayStatus`, `EodListResponse`, `EodResponse`, `EodPutRequest`;
  - error codes `eod_locked` and `version_conflict`.

  `ApiError` now keeps the body's `error.details`, and the API client has `getMyDay`, `listEod`, `getEod` and `putEod`.
- **EOD service in main** (`apps/desktop/src/main/server/eod.ts`):
  - **Day list:** today and the 6 days before, from `GET /me/eod?from&to`. Offline, the same 7 days from the computer's clock, marked "unknown".
  - **One day:** `GET /me/eod/{day}`; `not_found` means not written yet.
  - **Saving:** `PUT /me/eod/{day}` with `baseVersion` (0 for a new report); every save is a new version. Before sending, the content is cleaned (trimmed, empty task rows dropped, minutes whole and 0–1440, field limits). A report needs at least one task with a title.
  - **Read only:** days outside the 7-day window are read-only on this computer too (nothing is sent). `eod_locked` from the server makes the day read-only.
  - **`version_conflict`:** the newer version is taken from `error.details` (`latest`, `eod` or the EOD itself), or loaded with `GET /me/eod/{day}` when the answer does not carry it.
  - **Drafts:** unsaved text is kept in memory only, per user and day; never on disk, as it may hold patient data. Closing the window or an automatic sign-out does not lose it, until the app closes.
  - **Logs:** codes and days only, never report text.
- **The day's activity beside the editor** (`apps/desktop/src/main/eodDay.ts`):
  - **Sources:** `GET /me/days/{day}` plus this user's records of that day still waiting in the local queue (`LocalQueue.peek()`).
  - **What is added:** totals, apps with window titles, sites with pages, calls, the timeline, and first start / last end. The contract's limits are kept (50 apps/sites, 15 titles/pages).
  - **Offline:** server unreachable (or a server error) → only the queued records, with a note. `not_found` → an empty day.
- **EOD window** (`apps/desktop/src/renderer/src/pages/Eod.tsx`, route `#/eod`): a window of its own (about 1120×780). The timer window is small, and the Session 6 sign-in guard moves and resizes it.
  - **Days:** chips for the 7 days (Saved / Not written), plus "Look at an older day" (read-only).
  - **Editor:** tasks (title, minutes, notes; add / remove), roadblocks, plan for tomorrow, notes. Shows the tasks total and the time tracked on computers, and "Version N, saved …".
  - **Restore:** "Your unsaved changes were restored" with **Discard changes**.
  - **On `version_conflict`:** the newer version is shown, with **Combine both** (every task once, differing texts joined), **Use the newer version** or **Keep mine**. The next save is based on the newer version (`combineEod` in `common/eod.ts`).
  - **Activity panel:** totals, then apps, websites, calls and the timeline (first 300 rows), with "Includes N records from this computer not uploaded yet" and **Refresh**.
- **Stop / Sign out checks today's EOD:**
  - **The check:** main calls `GET /me/eod/{today}`, with an 8-second limit. No call is made when today's report was saved from this computer since the app started.
  - **Report there:** signs out as before (upload, "offline" heartbeat, `POST /auth/logout`).
  - **Report missing:** the EOD window opens in sign-out mode. The timer window says the report is missing (**Open the report** / **Keep working**). After the save, both windows offer **Stop and sign out**.
  - **Server can't be reached, or answers with an error:** the timer window says so, with **Sign out anyway**. Main accepts that for 2 minutes after the failed check, and only for the same user.
  - **Automatic sign-outs** (idle, lock, sleep, Windows sign-out, server-ended) call `endSession` directly and never wait. Every sign-out closes the EOD window.
  - **Unchanged:** no sign-out reason; Pause keeps its reasons.
  - **IPC:** main enforces the check. `session:end` (renderer-side `remote` / `device_revoked`, unused since Client-Session 1) is replaced by `session:signOut` and `session:signOutAnyway`.
- **Timer window:** an **End-of-day report…** button opens the EOD window on today.
- **Mock API** (`apps/desktop/scripts/mock-api.mjs`):
  - **Day:** `GET /me/days/{day}`, built from the records accepted by `/ingest`.
  - **List and reports:** `GET /me/eod?from&to` (max 31 days) and `GET/PUT /me/eod/{day}`, every version kept. The 7-day window is judged in the time zone sent at sign-in. A stale `baseVersion` gets 409 with `error.details.latest`; there are also `eod_locked` and `validation_failed`.
  - **Dev helpers:** `PUT /api/v1/dev/eod-status` forces errors; `POST /api/v1/dev/eod-conflict` saves a version "from another computer".
- **Manual QA workbooks and a new rule (asked for at the end of the session, before the push):**
  - **One workbook per track,** so each file has one writer (git cannot merge Excel files): `docs/manual-tests/QA_DEV2_DESKTOP.xlsx` and `docs/manual-tests/QA_DEV1_SERVER_ADMIN.xlsx`.
  - **Sheets:** each has "How to use" (columns, statuses, rule, privacy) and "Summary" (counts by session and status, formulas).
  - **Desktop workbook:**
    - sheet "Desktop" (171 rows): Sessions 4–6 imported from the Markdown checklists (117 rows), each marked Yes / Changed / Not in MVP with a note on what changed since (Firebase → server, username instead of email, remote end-session removed). Client-Session 1 (20), Client-Session 2 (13) and Client-Session 3 (21) are new;
    - sheet "Integration" (10 rows): the "check when it lands" points from PLAN.md, Blocked until the test server.
  - **Dev 1's workbook:** one grey example row only.
  - **Rule:** recorded in `CLAUDE.md` (a shared rule and an end-of-session step), `docs/tracks/DEV2_DESKTOP.md` and `docs/PLAN.md`. Every session creates or updates its manual test cases in its track's workbook before it is pushed. The three Markdown checklists now point to the desktop workbook.
- **Feature list for the product owner:** `docs/DESKTOP_FEATURES.md`, a short bullet list of every desktop feature built so far (Sessions 4–6, Client-Sessions 1–3) and what is not done yet.

### Results
- `npm test`: pass (234 tests; 32 new: 8 EOD helpers, 4 day merge, 19 EOD service, 1 API client). The Session 4–6 and Client-Session 1–2 tests pass unchanged.
- `npm run typecheck`: pass (desktop, admin web).
- `npm run test:server-db`: not run (server track).
- `npm run build:desktop`: builds (the EOD page is its own chunk).
- **QA workbooks:** opened and recalculated in Excel 16, with no formula errors. Desktop: 181 cases (165 Not run, 10 Blocked, 6 N/A), matching the rows. Dev 1: the example row.
- **Against the mock API (a scratch end-to-end test, not committed):**
  - **Day:** the reference combined the uploaded and queued records.
  - **Check and saves:** the check went missing → saved → done. Saves gave version 1, then 2. A save "from another computer" caused a conflict; combining and saving gave version 4.
  - **Window:** a day 7 days back was refused, 6 days back was accepted.
  - **Server errors:** a 503 let the employee sign out anyway, and the reference fell back to the queued records.
- **The real Electron app (built output, guard off, driven through DevTools):**
  - **Missing report:** sign-in → Stop / Sign out → the EOD window opened ("Write and save today's report to sign out"), and the timer window said the report is missing.
  - **Checks and draft:** an empty save was refused ("Add at least one task…"). Text typed, window closed and reopened → "Your unsaved changes were restored".
  - **Save and conflict:** saved as version 1. A conflict from the mock showed the newer version; **Combine both** merged the tasks, roadblocks and notes, and was saved as version 3.
  - **Sign-out:** **Stop and sign out** signed out with no extra check call (upload, offline heartbeat, logout `signed_out`), and the EOD window closed.
  - **Second user:** **Open the report** kept sign-out mode; **Stop and sign out** from the EOD window worked.
  - **Third user, server answering 503:** "The server could not check today's report…" → **Sign out anyway** → signed out.
  - **Logs:** the app log and the mock log have no report text.

### Differences from the plan
- **Both parts of Client-Session 3 done in one session:** all three checklist items are built and tested. The second half-day planned for it (18 Dec) is free for review fixes.
- **EOD in its own window,** not inside the timer window (size, and the sign-in guard resizes the timer window).
- **Drafts in memory only:** an encrypted draft on disk was not built. Unsaved text survives a closed window and an automatic sign-out, but not quitting or restarting the app.
- **Desktop rule: a report needs at least one task with a title** (minutes may be 0). Not in the contract; see the agreements below.
- **Extras:** "Look at an older day" (read-only), the restored-draft notice, **Sign out anyway** limited to 2 minutes after a failed check, and the tasks total next to the time tracked.
- **Built against the contract copy, not the contract files:** Dev 1's `api.ts` / `records.ts` were still not pushed.
- **New rule added during the session:** the manual QA workbooks (above). It touches the shared `CLAUDE.md`, with a small edit as the shared-file rule asks. Dev 1 is told in PLAN.md's open items.

### Still open (added to PLAN.md)
- Switch to the `@shared` contract files when Dev 1 pushes them; delete `common/contract.ts` (it now also holds the EOD and day shapes).
- **Dev 1:** add the server and admin test cases to `QA_DEV1_SERVER_ADMIN.xlsx` from Server-Session 1 on, delete the example row, and consider the same step in `docs/tracks/DEV1_SERVER_ADMIN.md`.
- **Agree with Dev 1:**
  - the `version_conflict` body carries the latest EOD in `error.details.latest`;
  - `GET /me/days/{day}` for a day without records answers 200 with zero totals and null `firstStartedAt` / `lastEndedAt` (the desktop also accepts `not_found`);
  - the server's EOD limits are at least the desktop's (50 tasks, title 200, task notes 1000, text fields 4000, minutes 0–1440), and it accepts minutes 0 and empty text fields.
- **FYI for Dev 1:** records being uploaded at that moment can be counted twice in the reference for a moment; the server day carries no ids to dedupe with.
- The session that is running right now (the app in focus) shows in the reference only once it closes. Switching to the EOD window usually closes it.
- **Test 1:**
  - Stop with today's report missing, then saved;
  - saves from two PCs (conflict and merge);
  - Stop while offline (**Sign out anyway**);
  - a late report for an earlier day, and an older day read-only;
  - an automatic sign-out with the EOD window open (window closes, draft kept until the app closes);
  - no report text in the app log.

### Next session prompt
```
Run Client-Session 4 from docs/PLAN.md (Dev 2, desktop track): Installer and updates.
Follow CLAUDE.md: first read docs/PLAN.md, docs/tracks/DEV2_DESKTOP.md,
docs/API_CONTRACT.md and the latest docs/SESSION_LOG.md entries (both tracks),
run git fetch and git status, tell me if anything is waiting to be pushed or
pulled, and ask me whether to use a new branch or continue on the current one.
Client-Sessions 1-3 are on branches client-session-1-server-login,
client-session-2-upload and client-session-3-eod: check whether they were merged
into main.
If Dev 1 has pushed packages/shared/src/api.ts and records.ts, switch the desktop
to them and delete apps/desktop/src/common/contract.ts; report any difference
from what the desktop expects (also the Client-Session 3 points to agree:
version_conflict body, empty /me/days, EOD limits). Otherwise keep the copy.
1. Each build gets its own version number (e.g. 0.3.0-test.1), shown in the
   timer window and sent as X-App-Version, so a stale install is noticed.
2. The installer takes the organization's client key and server address (Q28):
   installer option / command-line switch for IT, written to
   C:\ProgramData\Activity Monitor Pro\client.json as
   { "clientKey": "...", "baseUrl": "https://.../api/v1" }; the first-start key
   screen stays the fallback.
3. Update channel served from /updates on the server address (electron-updater
   generic provider): replace the Firebase Hosting URL in package.json publish
   and updater.ts; set PRODUCTION_API_BASE_URL if DevOps 1 has given the URL.
4. Code signing settings ready for when the certificate arrives (no certificate
   in the repo).
Keep the Session 4-6 and Client-Session 1-3 behaviour and tests passing.
At the end: run tests and typecheck, add or update the session's manual test
cases in docs/manual-tests/QA_DEV2_DESKTOP.xlsx, update docs/DESKTOP_FEATURES.md
if a feature was added, show the session summary, record it in docs/SESSION_LOG.md, tick Client-Session 4 in
docs/PLAN.md, give me the prompt for the next session, and ask me whether to
commit and push. Do not push before I say yes.
```

**Pushed** yes, to branch `client-session-3-eod` ("Add EOD editor and sign-out check (Client-Session 3)")
