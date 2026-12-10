# 2C Activity: product plan

Sources:
- 08 Dec 2026 meeting (prototype review).
- "Build feature list" (Time Doctor parity review for remote healthcare teams), merged 10 Dec 2026.
- Answers given on 10 Dec 2026.
- The existing v0.2.0 codebase.

Owner: Fahad. 2C Health API endpoints and tokens: Imran.

## 1. Decisions made

| Decision | Answer | What it means for the build |
| --- | --- | --- |
| Data hosting | **Stored locally: on a server the company controls, not in a cloud service** | Firebase is replaced by a self-hosted backend (section 3). Done first, so new features are built once |
| On-top login window | **Remind only** | Topmost window re-asserted on a timer; no kiosk mode, no OS lock |
| Devices | **Company and personal/contractor PCs** | No device management. Watchdog and auto-start work per user, without admin rights |
| Platforms | **Windows only** | |
| Auto-logoff | **Ends the tracker session only** | Never locks the PC or the EHR; sales material says so |
| Idle threshold | **Set by admin in Settings** | One setting drives idle, warning and logoff |
| Idle minutes before logoff | **Discarded** | Session cut back to the last input |
| Screen capture | **None at all** | Never built |
| Window titles | **Recorded** (Q14 answer) | Stay on by default as today. Admin per-app exclusion stays. Full URLs stay as today (admin can switch to domain only) |
| URL default | **Full URLs** (Q19 answer) | `urlMode: 'full'` stays the default; domain-only remains an admin setting |
| Timer start | **Starts on login** (Q1 answer) | No separate Start press after login; Start is the "resume" after a pause |
| Stop / Sign Out | **Same action: EOD form, then sign out** (Q2 answer) | |
| Activity level | **Active seconds per minute** (Q4 answer) | No global keyboard hook |
| Authentication | **2C Health login, for users and admins** | Our server checks credentials with 2C and issues its own token |
| Desktop controls | **Timer + Pause/Resume + Stop / Sign Out** | Desktop shows no settings |
| Settings | **Admin web portal only** | |
| Auto-start on boot | **Yes** | Already built; kept |
| Break reasons | **Break, Lunch, Meeting (offline), Other; admin-editable** (Q3 answer) | Pause asks for a reason; pauses last until Resume |
| Outside work hours | **Tracked, marked "after hours"** (Q5 answer) | Reports show after-hours time per day and person |
| Warning length and call cap | **60 s warning; calls postpone sign-out for up to 120 min** (Q13 answer) | Both are admin settings; the cap applies to every kind of call |

## 2. Admin panel: existing features are kept

Everything the admin panel shows and does today stays: same pages, same data, same layout. Only the data source behind it changes (Firebase → our own server API), in Session 3. Session 3 does not finish until this checklist passes against the new server:

| Page | Existing features kept |
| --- | --- |
| Team | Live status (active, idle, paused, offline), "Doing now", day start time, last seen, calls, team active time today, links to person and reports |
| Person | Day timeline, apps, websites with pages, window titles, calls (provider, detected by), app events, idle and paused totals, 30-day hours chart, CSV export |
| Reports | Date range, per-person filter, hours per day and per person, active/idle/paused/calls, days active, average per active day, top apps and websites, CSV / daily CSV / summary CSV |
| Alerts | Went offline / not started alerts, mark resolved |
| Audit log | Admin actions and settings changes, who/when/target/details, CSV export |
| Users | List with role, consent and account state; add user; change role; disable/enable; reset password (see note) |
| Settings | What is tracked, URL mode, exclusions, timing and retention, work hours and alerts, desktop app policy, call detection patterns, extension allowlist, reset to defaults |
| Live times | Shown in the employee's or the admin's time zone, by choice |

Note: once 2C Health login is live (Session 7), passwords belong to 2C Health. "Add user" then means activating a 2C account, and "Reset password" points to 2C Health instead of resetting here (Q18).

### New admin actions added by this plan
| Admin action | Session |
| --- | --- |
| Activity level on the Person timeline (Input lane, per record) and in Reports + CSVs; microphone calls with program name; Internet outages card on the Person page | S4 ✅ |
| Settings: logoff warning length, microphone exemption cap, break reasons, activity level on/off | S5 ✅ |
| Session audit tab: logins, logoffs, timeouts, lock/sleep, app killed, internet outages, with device and reason | S5 ✅ (Sessions page) |
| Remote "end session" for a user, devices list per user, revoke a device | S5 ✅ (Person page, Computers card) |
| "After hours" time in Reports (Q5) | S5 ✅ |
| Watchdog / tamper events in alerts | S6 |
| 2C role → admin mapping, break-glass admin | S7 |
| EOD reports: view by day/person, missing reports, export; EOD cutoff setting | S8 |
| Manual time: approve / reject | S8 |
| Leave: enter, approve, view | S8 |
| 2C sync: status, re-run, backfill a date range | S9 |
| Groups (teams/roles), assign users, productive/neutral/unproductive app ratings per group | S10 |
| Exports: CSV, XLSX and PDF on every report, timestamped | S10 |
| New alert types: EOD missing, inactivity in work hours, sync failed, app killed | S5 ✅ (signed out for inactivity), S6 ✅ (app killed), S8, S9, S10 |
| Server health: last backup, disk space, job status | S11 |
| AI chat, scheduled AI summaries with approval (future) | S12 |

## 3. Local storage: recommended stack

Product owner brief (pending decision): https://claude.ai/artifact/BfoGwjet9cBsifXmfREZtt

"Locally" here means **one central server the company controls** (office machine, or a virtual server rented and managed by the company). Admins need to see every employee's data, so data can't live only on each PC.

| Layer | Recommendation | Why |
| --- | --- | --- |
| Central database | **PostgreSQL 16** | Many PCs write at once; strong reporting SQL; JSONB for page/title lists; monthly table partitions keep a year of logs fast; a read-only role later for AI chat; mature backups |
| API server | **Node.js + TypeScript (Fastify)**, typed SQL with **Drizzle ORM** and versioned migrations | Same language as today; reuses `packages/shared` types; small and fast |
| Background jobs | **pg-boss** (job queue and cron stored in Postgres) | Replaces Cloud Functions schedules: summaries, presence/alerts, cleanup, 2C nightly sync. No extra service to run |
| Live updates | **Server-Sent Events** from the API | Replaces Firestore listeners on the Team and Person pages |
| Auth | 2C Health login → our own **JWT** (short access token + refresh token), roles in the database | Replaces Firebase Auth. Dev/break-glass local login until 2C APIs arrive |
| Web hosting | **Caddy** (automatic HTTPS) serving the admin web, the API and `/updates` for desktop auto-update | Replaces Firebase Hosting |
| Packaging | **Docker Compose** (postgres, api, caddy); also runs on a Windows server with Docker Desktop or WSL | One-command install and upgrade |
| Backups | Nightly `pg_dump`, encrypted, kept 30 days, copied off the server; restore tested | Firebase did this for us; now we must |
| Desktop offline store | Keep the existing DPAPI-encrypted queue. Move to **SQLite** (`better-sqlite3`) only if the self-service view needs offline history (decide in S10) | It works today; SQLite adds a native module to rebuild for Electron |

Why not SQLite on the server: it allows one writer at a time, can't be reached over the network without our API anyway, and makes backups, reporting and future AI queries harder. It would be fine below about 20 users, but PostgreSQL costs no more and won't need replacing later.

What this replaces: Firebase Auth, Firestore, security rules (the API now enforces the same access rules, with tests), Cloud Functions and Hosting. Prototype Firebase data is not migrated (Q11: start clean); a one-off export script can be added if needed.

## 4. Feature traceability ("Our app" column of the feature list)

Status: Done = in v0.2.0 (moves to the new server in S1–S3) · Partial · New. S# = the session that builds it.

### Session requirement 1: credential login with automatic logoff on inactivity
| Sub-feature | Priority | Status | S# |
| --- | --- | --- | --- |
| Username and password login via 2C Health (users and admins) | Must | New | S7 (local login in S1) |
| OS-level idle detection (system last-input time) | Must | Done | — |
| Idle threshold set by admin | Must | Done | — |
| Warning countdown with "Still here" (60 s) | Must | Done (S5): topmost on every monitor | S5 |
| Call and meeting exemption (microphone in use, capped) | Should | Done (S5): every kind of call, admin cap | S4 detect ✅, S5 exempt ✅ |
| Idle time discarded back to the last input on logoff | Must | Done (S5) | S5 |
| Logoff on sleep, lid close, OS lock, user switch | Must | Done (S5); user switch shows as lock | S5 |
| Sync before logoff | Must | Done (S5): every sign-out, offline-safe | S5 |
| Audit log of login, logoff, timeout (time, device, reason) for admins and employee | Must | Done (S5): Sessions page; employee sees own in the timer window | S5 |

### Session requirement 2: login window stays on top after logout
| Sub-feature | Priority | Status | S# |
| --- | --- | --- | --- |
| Always-on-top login window, re-asserted on a timer | Must | Done (S6) | S6 |
| Cover every monitor, hot-plugged monitors too | Must | Done (S6): login window + reminder per monitor | S6 |
| True workstation block | Could | Won't build (remind only) | — |
| Watchdog restarts the app if killed + tamper log | Should | Done (S6) | S6 |
| Accessibility | Must | Done (S6): login, consent, reminders | S6 |
| Password field protection (hidden from capture/sharing) | Must | Done (S6) | S6 |

### Parity checklist
| Feature | Priority | Status | S# |
| --- | --- | --- | --- |
| Interactive timer (start on login, pause, stop), nothing captured while paused | Must | Done (S5) | S5 (EOD on Stop in S8) |
| Linux / Chrome app | Could | Won't build (Windows only); browser extension exists | — |
| App and website usage, domain level | Must | Done | — |
| Page and window titles | Avoid (list) | Done, **kept on by decision**; per-app exclusion kept | — |
| Activity level (active seconds per minute) | Should | Done (S4) | S4 |
| Idle detection and inactivity alerts | Must | Partial: idle engine and "signed out for inactivity" alert done (S5) | S5 ✅, S10 |
| Meeting detection by microphone in use | Should | Done (S4) | S4 |
| Internet connectivity report | Should | Done (S4): outages on the Person page | S4 |
| Unusual activity detection | Could | New | S12 |
| Manual time entry, labelled | Must | New | S8 |
| Break tracking / leave tracking | Must | Partial: breaks with reasons done (S5); leave in S8 | S5 ✅ / S8 |
| Export CSV, XLS, PDF, timestamped | Must | Partial (CSV) | S10 |
| Timeline report | Must | Done | S10 adds 2C data |
| Individual and team dashboards (employee sees what the manager sees) | Must | Partial | S10 |
| Executive dashboard | Could | New | S12 |
| Productive/unproductive app ratings by group | Should | New | S10 |
| Scheduled AI summaries, human approval | Could | New | S12 |
| Employee self-service view | Must | Partial | S10 |
| Audit logs in the base product | Must | Done (admin actions; sessions added in S5) | S5 ✅ |

### Meeting items
| Item | Status | S# |
| --- | --- | --- |
| Nightly pull of yesterday's 2C Health data | New | S9 |
| End of Day report | New | S8 |
| Combined desktop + 2C record | New | S10 |
| Admin AI chat | New (future) | S12 |

## 5. Other architecture decisions

1. **One idle engine:** at the admin threshold a topmost warning shows a 60 s countdown with **Still here**. At zero: cut the session back to the last input, flush the queue, write a `timeout` session event, show the login window. Lock, sleep, lid close and user switch end the session at once. An active microphone (Windows `CapabilityAccessManager\ConsentStore\microphone`) postpones logoff up to an admin cap.
2. **Activity level:** sample "any input since last check" every second; store active seconds per minute on each session.
3. **Session events table:** login, logoff, timeout, lock, sleep, user switch, app killed, connectivity lost/restored, with device id, name and reason. Employees read their own rows; admins read all.
4. **Watchdog:** a per-user Windows Scheduled Task (no admin rights) restarts the app; an unclean previous exit is logged as `app_killed`.
5. **2C sync:** nightly pg-boss job through a `TwoCHealthClient` adapter; source ids as primary keys, so re-runs don't duplicate; `sync_runs` log; admin backfill.
6. **Ingestion is idempotent:** the desktop keeps generating record ids; the API inserts with `ON CONFLICT DO NOTHING`. Daily summaries are updated in the same transaction, so each record is counted exactly once.
7. **Secrets** (2C token, JWT keys, AI key) in the server's environment file, outside the repo, readable only by the service.

## 6. Sessions

> **Status 10 Dec 2026: the local-storage decision (section 3) is pending with the product owner, and the 2C login API has not arrived.** Sessions 1–3 wait for the decision, and so do Sessions 7–9, which would otherwise be built twice. Interim order: **Session 6 (done) → Session 4 (done) → Session 5 (done) → Session T (hardware tests and deployment)**. These are desktop-first: keep backend changes to `packages/shared` types and the desktop queue records, using today's Firebase only where needed, so they carry over to whichever backend is chosen.

Each session ends with tests and typecheck passing, a summary in `docs/SESSION_LOG.md`, and the next session's prompt. Pushing happens only on request (`CLAUDE.md`).

### Session 0: Discovery and plan ✅
- [x] Meeting notes, feature list, codebase review; plan, working rules, session log
- [x] Answers to Q0 (local storage), Q1, Q2, Q4, Q14 recorded

### Session 1: Server foundation
- [ ] `apps/server`: Fastify + TypeScript, Drizzle schema and migrations for users, settings, activities, application_logs, browser_logs, calls, app_events, daily_summaries, alerts, audit_logs
- [ ] `docker-compose.yml` for development (postgres + api)
- [ ] Auth: local login (dev and break-glass admin), JWT access + refresh tokens, role checks; `TwoCHealthClient` interface with a mock
- [ ] Batch ingestion endpoint (idempotent), settings read/write, profile/status/heartbeat endpoints
- [ ] Authorization tests porting every case of `tests/rules/firestore.rules.test.mjs`

### Session 2: Server jobs and admin API
- [ ] Daily summaries updated on ingest (exactly once), presence check and offline / not-started alerts, retention cleanup, audit logging (pg-boss)
- [ ] Admin endpoints for every query the admin panel uses today (team, person day, range reports, alerts, audit, users, settings)
- [ ] Live updates over SSE (team status, current activity)
- [ ] Port `functions/src/logic.ts` tests; API tests for each endpoint

### Session 3: Switch the apps to the server and deploy
- [ ] Desktop: sync, auth, settings and heartbeat use the API (queue unchanged)
- [ ] Admin web: replace `core/data.ts`, `core/live.ts`, `core/firebase.ts` and the callables with an API client; pages unchanged
- [ ] **Admin parity checklist (section 2) passes**
- [ ] Remove the Firebase dependencies, rules, functions and hosting config
- [ ] Production compose with Caddy (HTTPS), nightly encrypted backups, `/updates` for desktop auto-update; server install guide
- [ ] Desktop 0.3.0 pointed at the server URL

### Session 4: Tracking engine ✅
- [x] Activity level (active seconds per minute) on each session; shown on the admin timeline and reports (`activeSec` + `activeMinutes` on app/browser/call `activities`; `trackers/activitySampler.ts`)
- [x] Microphone-in-use detection → call sessions with `detectedBy: 'microphone'` (`trackers/microphone.ts`; provider `'other'` + program name for non-Zoom/RingCentral programs)
- [x] Internet connectivity periods → events and an outage view on the person page (`internet_lost` / `internet_outage` app events; `trackers/connectivity.ts`)
- [x] Titles and URLs recorded as today (Q19: full URLs); per-app exclusion kept and verified with tests (excluded browsers are no longer read at all)
- [x] Manual test checklist: [docs/manual-tests/session-4-tracking-engine.md](manual-tests/session-4-tracking-engine.md) (not yet run, see open items)

### Session 5: Timer, breaks, automatic logoff and session audit ✅
- [x] Desktop main window: visible timer (starts on login), **Pause** with reason / **Resume**, **Stop / Sign Out** (EOD hook added in S8). Old dashboard and Settings page removed (self-service view returns in S10) (`renderer/src/pages/Timer.tsx`, `main/dayTimer.ts`)
- [x] Idle engine with warning window, Still here, logoff, idle time discarded; immediate logoff on lock/sleep/lid/user switch; capped call exemption (the cap lives in the idle engine, for every kind of call; `isMicCall` removed). Warning window topmost on every monitor with content protection, built like the S6 reminder windows; logoff hands over to the S6 sign-in guard (`main/idleEngine.ts`, `main/warningGuard.ts`, `renderer/src/Warning.tsx`)
- [x] Flush before every logoff (works offline): records closed into the queue, queue written to disk at once, upload tried for up to 8 s
- [x] Session events with device (`deviceId` / `deviceName` on every `app_events` row; `main/device.ts`); admin **Sessions** page; employee sees their own ("My sessions today" in the timer window)
- [x] Admin: new settings (warning length, call cap, break reasons, activity level on/off), remote end session (all computers or one), computers per user with remove / allow again, "signed out for inactivity" alert. Activity level off stops the `ActivitySampler` and leaves `activeSec` off the records
- [x] Sessions page includes the S4 `internet_lost` / `internet_outage` events
- [x] Idle engine tests with a fake clock (`main/idleEngine.test.ts`, 13 tests)
- [x] Q5: "after hours" time in Reports (stat, columns, CSVs)
- [x] Manual test checklist: [docs/manual-tests/session-5-timer-idle-logoff.md](manual-tests/session-5-timer-idle-logoff.md) (not yet run, see open items)

### Session T: Hardware tests and deployment (interim, while S1 and S7 are blocked)
- [ ] Deploy the S4 + S5 Firestore rules and indexes and the S5 Cloud Functions to `desktop-activity` (`npm run deploy:rules`, `npm run deploy:functions`)
- [ ] Install Java 11+ and the Firebase CLI; run `npm run test:rules` (S4, S5 and S6 rule cases have never run) and fix failures
- [ ] Build and install the desktop app; run the S6, S4 and S5 manual checklists on real Windows PCs (multi-monitor, full-screen apps, RDP, Narrator/NVDA, sleep/lock, offline); record results in the files
- [ ] Fix what fails (within the S4–S6 scope); list anything bigger as open items

### Session 6: Always-on-top login window and watchdog ✅
- [x] Topmost login window on every monitor, re-asserted, hot-plug handled, remind only (`apps/desktop/src/main/loginGuard.ts`)
- [x] Content protection on the login, consent and reminder windows; accessibility (focus, screen readers, high contrast, keyboard). The S5 warning window must reuse it (see S5)
- [x] Per-user Scheduled Task watchdog (`watchdog.ts`), created by the installed app after consent (Q17) instead of by the installer, so it has the right exe path; both installers delete it on uninstall. `app_killed` tamper event (`runState.ts`) and alert; clean uninstall
- [x] Manual test checklist written: [docs/manual-tests/session-6-login-window-watchdog.md](manual-tests/session-6-login-window-watchdog.md) (not yet run on hardware, see open items)

### Session 7: 2C Health authentication
Blocked on Imran: login API, response format, user id and role fields, test accounts.
- [ ] Real `TwoCHealthClient` login; users keyed by 2C user id; role mapping (Q9); break-glass admin kept
- [ ] Desktop and admin web login with 2C credentials; failed-login rate limiting and session events
- [ ] Users page adjusted (Q18)

### Session 8: EOD report, manual time and leave
- [ ] EOD form (Date, Task rows with time spent, Roadblocks, Plan for tomorrow) on Stop / Sign Out, reminder if missing, editing cutoff (Q6)
- [ ] Manual time entry, labelled "manual", admin approval (Q16)
- [ ] Leave days (employee request / admin entry); no alerts on leave days
- [ ] Admin EOD page, manual time and leave lists, `eod_missing` alert (Q7); optional Google Sheet import (Q8)

### Session 9: 2C Health nightly sync
Blocked on Imran: data endpoints, service token, sample responses.
- [ ] Nightly job + admin backfill, idempotent `external_activities`, `sync_runs`, failure alert
- [ ] Field allowlist; tests with recorded sample responses; admin sync status panel

### Session 10: Dashboards, reports and exports
- [ ] Combined daily summaries (desktop + 2C + manual + EOD claimed vs tracked)
- [ ] Employee self-service view (same data as the manager sees), opened from the desktop app
- [ ] Team dashboard and timeline with 2C items; inactivity alerts in work hours
- [ ] Groups and productive/neutral/unproductive ratings per group
- [ ] CSV, XLSX and PDF exports with generated-at and generated-by stamps

### Session 11: Hardening and release 1.0
- [ ] Load test (a month of data, all users), security review of the API, restore-from-backup drill
- [ ] Final consent text (titles, URLs, activity level, microphone in use, no screen capture), `CONSENT_VERSION` bump
- [ ] Server health page for admins; installer, code signing if available, release notes, README

### Session 12 (future): AI and extras
- [ ] Admin AI chat (read-only database role, aggregate tools, audit log)
- [ ] Scheduled AI summaries / pre-payroll checks with human approval
- [ ] Unusual activity detection (review only); executive dashboard

## 7. Open items

### Questions (each has a proposed default so work can continue)

| # | Question | Proposed default | Needed by |
| --- | --- | --- | --- |
| Q0a | Where does the server run: an office machine, or a virtual server the company rents? Remote staff must reach it over the internet: which domain name? | Rented Linux VM with Docker, domain like `activity.<company-domain>`, HTTPS by Caddy | S3 |
| Q0b | Who looks after the server (updates, backups, disk)? | Fahad's team; backups copied to a second location nightly | S3 |
| Q6 | EOD editable after submitting? Until when? | Until 12:00 the next day | S8 |
| Q7 | Alert when an EOD is missing? | Yes, next morning | S8 |
| Q8 | Import past EOD rows from the Google Sheet? | One-time CSV import if the format is stable | S8 |
| Q9 | Which 2C Health roles become admins? | List in Settings; nobody by default | S7 |
| Q10 | Keep a break-glass local admin? | Yes, one account | S1 |
| Q11 | Migrate prototype Firebase data or start clean? | Start clean | S3 |
| Q12 | Which 2C data beyond call logs? | Call logs first | S9 |
| Q15 | One company or several clinics (orgs)? | One org; schema keeps `org_id` | S1 |
| Q16 | Manual time needs admin approval? | Yes | S8 |
| Q18 | After 2C login: "Add user" = activate a 2C account; "Reset password" removed (done in 2C Health). OK? | Yes | S7 |

Answered on 10 Dec 2026: Q0 (local storage → self-hosted PostgreSQL), Q1 (timer starts on login), Q2 (Stop = EOD then sign out), Q4 (active seconds per minute), Q14 (titles recorded), Q17 (watchdog task on personal PCs: yes, with consent and clean uninstall; consent text updated, `CONSENT_VERSION` 2). Q19 answered in Session 4: full URLs by default, as today. Q3, Q5 and Q13 answered in Session 5 (the proposed defaults; see section 1).

### Follow-ups from finished sessions
- **Deploy before the Session 5 desktop build goes out:** `npm run deploy:rules` (new `app_events` types, protected `endSession` / `revokedDevices` user fields, new `app_events (userId, day)` index for the Sessions page) and `npm run deploy:functions` (`endUserSession`, `setDeviceRevoked`, the "signed out for inactivity" alert). Older rules refuse the new sign-out events and the desktop sync drops refused records as "already saved", so they would be lost.
- **S5 manual tests:** run [the checklist](manual-tests/session-5-timer-idle-logoff.md) on Windows: warning on every monitor, lock/sleep/user switch, calls with the cap, offline sign-out, remote end session and removed computers.
- **Consent re-acceptance (S5):** `CONSENT_VERSION` is now 4 (automatic sign-out, computer name), so everyone sees the consent notice once more.
- **Queued records of a signed-out user:** records wait in the encrypted queue until the same user signs in again on that PC (unchanged from before, but sign-outs are now frequent). The server sync in S3 could upload them with a device token instead.
- **Backend carry-over (S5):** the S1 schema needs `app_events.device_id` / `device_name` and the six new event types (or a `session_events` table), a `devices` table (user, device id, name, first/last seen, revoked), and remote end-session requests; S2 ingest raises the `inactive_logoff` alert and can store after-hours seconds in daily summaries; the API enforces that only admins end sessions or revoke devices.
- **Unused desktop dependency:** `recharts` is no longer used by the desktop app (the dashboard was removed); remove it when the lockfile is next touched.
- **Rules deployed (done 10 Dec 2026, after Session 4):** the Session 4 `firestore.rules` (with the S6 `app_killed` change) are live on `desktop-activity`, so S4 desktop builds can go out. The rules compiled on the server; the rules tests have still never run (Java 11+ needed, below).
- **S4 manual tests:** run [the checklist](manual-tests/session-4-tracking-engine.md) on Windows: real Teams/Meet/Zoom calls, Wi-Fi off/on, sleep/wake, proxy. Most important: B6 (a program that crashes during a call must not leave a microphone call open forever).
- **S6 manual tests:** run [the checklist](manual-tests/session-6-login-window-watchdog.md) on an installed build: multi-monitor, full-screen apps, RDP, Narrator/NVDA, high contrast, non-admin account. Record results in the file.
- **Rules tests need Java 11+:** `npm run test:rules` could not run in S6, S4 or S5 (the dev PC still has Java 8, and `firebase` is not installed globally; `npx firebase-tools` needs Java 11+). The S6 rules change (`app_killed`), the S4 rules changes (`provider: 'other'`, `internet_lost`, `internet_outage`) and the S5 changes (six sign-out event types, protected `endSession` / `revokedDevices`) have test cases that have never been run. Planned for Session T.
- **Consent re-acceptance:** `CONSENT_VERSION` went from 1 to 2 in S6 (watchdog sentence) and to 3 in S4 (activity level, microphone use, internet drops), so every employee sees the consent notice once more. S11 bumps it again for the final text.
- **Backend carry-over:** the `app_killed` alert is a Firestore trigger (`onAppEventCreated`) for now; port it to the server ingest path in S2 (alert on `app_events` rows of type `app_killed`).
- **Backend carry-over (S4):** the S1 schema needs `activities.active_sec` + `active_minutes` (int array), `calls.app` and provider `'other'`, and the two internet event types. S2 daily summaries should add input seconds for app/browser rows; Firebase summaries were left unchanged (Reports compute activity level from raw `activities`). S3: point `CONNECTIVITY_PROBE_URL` (`trackers/internetProbe.ts`) at the server's health URL.
- **Microphone in Store apps:** Store apps are reported by package name (e.g. `msteams`). Exclusion works with the package name, or with the exe names listed in `PACKAGE_EXES` (`trackers/microphone.ts`, Teams and WhatsApp for now). Add others if admins need them.
- **Watchdog startup cost:** every 5 minutes the task starts a second copy that exits at once (single-instance lock). If that is noticeable on slow PCs, consider a tiny launcher exe in S11.

### Dependencies (people)
- **Imran:** 2C Health login API, data endpoints, service token, sample responses, test accounts (blocks S7, S9)
- **IT / management:** server and domain (Q0a, Q0b) before S3
- **Account Manager:** stakeholder meetings (Dr. Saima, Dr. Ruj, Farhat Alvi, Khani): bring Q3, Q5 to Q8, Q12, Q16
- **Mahmood:** handover of the prototype and the existing Firebase project (it can be shut down after S3)

### Risks
- **PHI in titles and URLs:** titles stay recorded by decision. They may contain patient names, so the server disk must be encrypted, access logged, backups encrypted, and the consent text must say titles are recorded.
- **Self-hosting:** uptime, security patches and backups are now our job. A tested restore is part of S11.
- **Personal devices:** consent and local labour law; tracking must stop fully on Stop / Sign Out.
- **Topmost window** can be covered by other topmost or full-screen apps (accepted: remind only).
- **Unsigned installer:** SmartScreen warnings until code signing is bought.
