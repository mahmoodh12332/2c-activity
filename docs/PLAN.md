# 2C Activity: product plan

Sources:
- 08 Dec 2026 meeting (prototype review).
- "Build feature list" (Time Doctor parity review for remote healthcare teams), merged 10 Dec 2026.
- Answers given on 10 Dec 2026.
- The existing v0.2.0 codebase.

Owner: Fahad. 2C Health API endpoints and tokens: Imran.

## 1. Decisions made

> **Direction change, 10 Dec 2026 (Session T): local-only desktop app.** The employee works on a remote PC where the app is installed, signs in with 2C Health credentials, works until Stop / Sign out, and before signing out produces an **EOD report that the system fills in from the day's record**. The employee can edit it (add or remove anything), saves it to a local drive, and is responsible for it. The app keeps its own record of the day and of every saved EOD on the PC, so the original stays next to the edited report. There is **no central database for now**: Firebase, the Cloud Functions and the admin web portal are removed in Session L. The self-hosted server (section 3) and the admin portal (section 2) are **parked** until central storage is approved. PHI: titles and URLs may appear in the EOD; accepted, because reports stay internal.

| Decision | Answer | What it means for the build |
| --- | --- | --- |
| Data hosting | **On each PC (local-only), 10 Dec 2026.** Earlier answer: a server the company controls; now parked | Records stay in an encrypted store on the PC. Firebase removed in Session L. Central server (section 3) only if approved later |
| EOD report | **Filled in by the system, editable by the employee, saved to a local drive** (10 Dec 2026) | Required on Stop / Sign out (S8). Pre-filled from the day's record; the app keeps the record and each saved EOD version; PDF + CSV to a folder the user picks |
| Admin web portal | **Parked** (10 Dec 2026) | No portal while there is no central storage. Section 2 parity applies only if it returns |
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
| Authentication | **2C Health login** | Local-only: the desktop calls the 2C login API directly (Q20). The earlier design (our server checks with 2C and issues its own token) is parked with section 3 |
| Desktop controls | **Timer + Pause/Resume + Stop / Sign Out** | Desktop shows no settings |
| Settings | **Settings file shipped with the installer** (10 Dec 2026; was: admin web portal only) | IT edits it per install (Q21); employees can't change it from the app |
| Auto-start on boot | **Yes** | Already built; kept |
| Break reasons | **Break, Lunch, Meeting (offline), Other; admin-editable** (Q3 answer) | Pause asks for a reason; pauses last until Resume |
| Outside work hours | **Tracked, marked "after hours"** (Q5 answer) | Reports show after-hours time per day and person |
| Warning length and call cap | **60 s warning; calls postpone sign-out for up to 120 min** (Q13 answer) | Both are admin settings; the cap applies to every kind of call |

## 2. Admin panel: existing features are kept (parked)

> **Parked 10 Dec 2026:** the admin portal is removed in Session L with Firebase. This section applies again only if central storage is approved.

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

## 3. Local storage: recommended stack (parked)

> **Parked 10 Dec 2026:** data stays on each PC for now (section 1). The central stack below is kept for when central storage is approved.
>
> **On-PC storage (proposed for Session L):** an embedded, encrypted **SQLite** file per Windows user in the app-data folder. Nothing to install, no server, no admin rights. Library `better-sqlite3-multiple-ciphers` (SQLCipher encryption; a native module, so the build must rebuild it for Electron). The random database key is protected with Windows DPAPI (Electron `safeStorage`), so only that Windows user can open it. Tables mirror today's collections (`activities`, `application_logs`, `browser_logs`, `calls`, `app_events`) plus `eod_reports` (one row per saved version, with the system snapshot) and `local_users`; client-generated ids stay, so an upload to a central server later remains possible. Rows are append-only (EOD versions added, never overwritten), with a daily retention cleanup (Q23). The current encrypted `queue.json` is imported on the first start of the new version. Settings come from `C:\ProgramData\Activity Monitor Pro\settings.json` (written by IT or the installer; read-only for users), falling back to built-in defaults. Why not keep the JSON queue: it is read and rewritten whole on every save and can't be queried, which is fine for a queue emptied every minute but not for months of history and EOD lookups.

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

> **Status 10 Dec 2026 (updated in Session T): local-only desktop app (section 1).** Order: **Session 6 ✅ → Session 4 ✅ → Session 5 ✅ → Session T ✅ → Session L (local-only mode) → Session 8 (local EOD) → Session 7 (2C login, when the API arrives) → Session 11 (release)**. Session 10 shrinks to the employee's own view. **Parked until central storage is approved:** Sessions 1, 2, 3 and 9, the admin parts of 8 and 10, and the S5 remote actions. Until Session L the desktop still syncs to Firebase `desktop-activity` (Spark plan, so no Cloud Functions; rules deployed in Session T).

Each session ends with tests and typecheck passing, a summary in `docs/SESSION_LOG.md`, and the next session's prompt. Pushing happens only on request (`CLAUDE.md`).

### Session 0: Discovery and plan ✅
- [x] Meeting notes, feature list, codebase review; plan, working rules, session log
- [x] Answers to Q0 (local storage), Q1, Q2, Q4, Q14 recorded

### Session 1: Server foundation (parked: central storage)
- [ ] `apps/server`: Fastify + TypeScript, Drizzle schema and migrations for users, settings, activities, application_logs, browser_logs, calls, app_events, daily_summaries, alerts, audit_logs
- [ ] `docker-compose.yml` for development (postgres + api)
- [ ] Auth: local login (dev and break-glass admin), JWT access + refresh tokens, role checks; `TwoCHealthClient` interface with a mock
- [ ] Batch ingestion endpoint (idempotent), settings read/write, profile/status/heartbeat endpoints
- [ ] Authorization tests porting every case of `tests/rules/firestore.rules.test.mjs`

### Session 2: Server jobs and admin API (parked: central storage)
- [ ] Daily summaries updated on ingest (exactly once), presence check and offline / not-started alerts, retention cleanup, audit logging (pg-boss)
- [ ] Admin endpoints for every query the admin panel uses today (team, person day, range reports, alerts, audit, users, settings)
- [ ] Live updates over SSE (team status, current activity)
- [ ] Port `functions/src/logic.ts` tests; API tests for each endpoint

### Session 3: Switch the apps to the server and deploy (parked: central storage)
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

### Session T: Hardware tests and deployment (interim, while S1 and S7 are blocked) ✅ (manual tests moved to open items)
- [x] Deploy the S4 + S5 Firestore rules and indexes to `desktop-activity` (`npm run deploy:rules`, 10 Dec 2026)
- [x] ~~Deploy the S5 Cloud Functions~~: **not possible and dropped.** `desktop-activity` is on the Spark plan (Functions need Blaze), and no functions were ever deployed there. Firebase goes away in Session L, so it was not upgraded
- [x] Install Java 11+ (Temurin 21) and the Firebase CLI (15.39); run `npm run test:rules`: 11/11 pass, rules unchanged (the script needed a file glob for Node 24)
- [x] Build the installer (`npm run dist:desktop`, 10 Dec 2026)
- [ ] ~~Run the S6, S4 and S5 manual checklists~~: **moved to open items** ("Manual hardware tests"). The first S6 run tested an old pre-S6 build by mistake (the installer had not replaced it), so its results were discarded
- [x] Plan changed to the local-only direction (section 1, Session L, CLAUDE.md)

### Session L: Local-only mode (new, 10 Dec 2026)
- [ ] Records stay on the PC: the encrypted queue becomes a permanent local store (or SQLite, decide here), kept for a set number of days (Q23), per Windows user; nothing uploads
- [ ] Settings come from a settings file shipped with the installer (Q21) instead of `settings/main`; same fields and defaults as today
- [ ] Temporary local sign-in until the 2C login API arrives (S7), keeping the S6 sign-in window, consent and S5 sign-out flow
- [ ] Remove Firebase (Auth, Firestore sync, rules, functions, hosting) and the admin web app; remove S5 remote end-session / removed-computer handling from the desktop (parked with central storage)
- [ ] New update channel for the installer (Q22)
- [ ] Employee's own history in the timer window (sessions, worked time per day) reads the local store

### Session 6: Always-on-top login window and watchdog ✅
- [x] Topmost login window on every monitor, re-asserted, hot-plug handled, remind only (`apps/desktop/src/main/loginGuard.ts`)
- [x] Content protection on the login, consent and reminder windows; accessibility (focus, screen readers, high contrast, keyboard). The S5 warning window must reuse it (see S5)
- [x] Per-user Scheduled Task watchdog (`watchdog.ts`), created by the installed app after consent (Q17) instead of by the installer, so it has the right exe path; both installers delete it on uninstall. `app_killed` tamper event (`runState.ts`) and alert; clean uninstall
- [x] Manual test checklist written: [docs/manual-tests/session-6-login-window-watchdog.md](manual-tests/session-6-login-window-watchdog.md) (not yet run on hardware, see open items)

### Session 7: 2C Health authentication
Blocked on Imran: login API, response format, user id field, test accounts, and whether the desktop can call it directly (Q20).
- [ ] Desktop calls the 2C login API directly (`TwoCHealthClient` in the desktop main process); local records keyed by 2C user id; replaces the temporary local sign-in from Session L
- [ ] Sign-in failures handled (wrong password, 2C unreachable, rate limited), with session events
- Parked with central storage: role mapping (Q9), admin web login, Users page (Q18)

### Session 8: EOD report, manual time and leave
Local-only (10 Dec 2026); can be built before the 2C login API arrives.
- [ ] EOD on Stop / Sign out: the system fills it in from the day's record (signed in/out, worked time, breaks with reasons, idle sign-outs, apps and websites with time and titles, calls, outages). The employee adds tasks with time spent, roadblocks and plan for tomorrow, and can **edit, add or remove anything**
- [ ] Saved to a local folder the user picks (PDF + CSV; remembered for next time); sign-out continues after saving (whether it can be skipped: Q24)
- [ ] The app keeps the day's tracked record and **every saved EOD version** in the local store, so the system record stays next to the edited report; past EODs can be reopened and saved again
- [ ] Manual time entry, labelled "manual", inside the EOD
- Parked with central storage: admin EOD page, approval of manual time (Q16), leave, `eod_missing` alert (Q7), Google Sheet import (Q8), editing cutoff (Q6)

### Session 9: 2C Health nightly sync (parked: central storage)
Blocked on Imran: data endpoints, service token, sample responses.
- [ ] Nightly job + admin backfill, idempotent `external_activities`, `sync_runs`, failure alert
- [ ] Field allowlist; tests with recorded sample responses; admin sync status panel

### Session 10: Dashboards, reports and exports
> Local-only (10 Dec 2026): only the **employee's own view** (day / week / month from the local store, with CSV/PDF export) is built now. Team dashboards, 2C items, groups and ratings are parked with central storage.

- [ ] Combined daily summaries (desktop + 2C + manual + EOD claimed vs tracked)
- [ ] Employee self-service view (same data as the manager sees), opened from the desktop app
- [ ] Team dashboard and timeline with 2C items; inactivity alerts in work hours
- [ ] Groups and productive/neutral/unproductive ratings per group
- [ ] CSV, XLSX and PDF exports with generated-at and generated-by stamps

### Session 11: Hardening and release 1.0
> Local-only (10 Dec 2026): the load test becomes "a month of local data on one PC"; API security review, backup restore and server health page are parked.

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
| Q20 | Can the desktop call the 2C login API directly, without a secret service token in the app? (Imran) | Yes, user credentials only; if a secret is needed, a small 2C-side proxy is required | S7 |
| Q21 | Who sets the settings file (idle time, warning, call cap, break reasons, exclusions, work hours), and per PC or one for all? | IT, one file for all, shipped with the installer; changed by a new installer or a file in `ProgramData` | L |
| Q22 | Where do installer updates come from now that Firebase Hosting goes? | A company file share or GitHub Releases (private), checked at start | L |
| Q23 | How long are records and EODs kept on the PC? | 90 days of records (as today); EODs kept until the user deletes them | L |
| Q24 | Can the employee skip the EOD and still sign out (e.g. at an automatic sign-out)? | Stop / Sign out requires it; automatic sign-outs don't, and the EOD is offered at the next sign-in that day | S8 |

Answered on 10 Dec 2026: Q0 (local storage → self-hosted PostgreSQL), Q1 (timer starts on login), Q2 (Stop = EOD then sign out), Q4 (active seconds per minute), Q14 (titles recorded), Q17 (watchdog task on personal PCs: yes, with consent and clean uninstall; consent text updated, `CONSENT_VERSION` 2). Q19 answered in Session 4: full URLs by default, as today. Q3, Q5 and Q13 answered in Session 5 (the proposed defaults; see section 1).

### Follow-ups from finished sessions
- **Manual hardware tests (from Session T, not yet run):** the S6, S4 and S5 checklists in `docs/manual-tests/`. First:
  1. Quit every "Activity Monitor Pro" process.
  2. Install the current build.
  3. Check that the installed bundle is the new one: the app log shows `[guard]` lines, and `%LOCALAPPDATA%\Programs\Activity Monitor Pro\resources\app.asar` has today's build time.
  The first attempt ran on a pre-S6 build: C1–C3 (window covered by full-screen apps), D1 (Snagit captured the sign-in window) and F2 (password not cleared) "failed" there, and those features are not in that build. **Retest C1, D1 and F2 first.** If Snagit still captures while Snipping Tool shows black, document it as a Snagit limitation. Admin-portal and Cloud Functions steps (S6 G3, S5 B9, F1–F6, F9–F10, S4 A3–A4) are N/A (local-only). Best run after Session L, on the local-only build. Tests needing extra hardware: second monitor (S6 B, S5 B7), second PC for RDP (S6 E), laptop (lid, battery), non-admin account (S6 G12), Teams/Zoom (S4 B, S5 C).
- **Test builds need their own version number:** every build is 0.2.0, so a stale install is hard to notice (this caused the Session T mix-up). Give test builds a distinct version (e.g. 0.2.1, 0.3.0-test.1) from Session L on.
- **No Cloud Functions on `desktop-activity` (found in Session T):** the project is on the Spark plan and functions were never deployed, so on the live project user management, daily summaries, alerts, audit log, offline marking, cleanup and the S5 remote actions have never worked. Decided not to upgrade to Blaze: Firebase is removed in Session L. The S5 rules and index **were** deployed (10 Dec 2026), so S5 sign-out events are accepted.
- **Rules tests run (Session T):** `npm run test:rules` passes 11/11 with Temurin 21 and firebase-tools 15.39. firebase-tools warns that v16 will need Java 25; irrelevant once Firebase is removed in Session L.
- **Consent re-acceptance (S5):** `CONSENT_VERSION` is now 4 (automatic sign-out, computer name), so everyone sees the consent notice once more.
- **Queued records of a signed-out user:** records wait in the encrypted queue until the same user signs in again on that PC (unchanged from before, but sign-outs are now frequent). Local-only (Session L): nothing uploads any more, so this goes away; the local store stays per Windows user.
- **Backend carry-over items below are parked** with central storage (10 Dec 2026); they apply only if Sessions 1–3 return.
- **Backend carry-over (S5):** the S1 schema needs `app_events.device_id` / `device_name` and the six new event types (or a `session_events` table), a `devices` table (user, device id, name, first/last seen, revoked), and remote end-session requests; S2 ingest raises the `inactive_logoff` alert and can store after-hours seconds in daily summaries; the API enforces that only admins end sessions or revoke devices.
- **Unused desktop dependency:** `recharts` is no longer used by the desktop app (the dashboard was removed); remove it when the lockfile is next touched.
- **S4 manual tests:** part of "Manual hardware tests" above. Most important: B6 (a program that crashes during a call must not leave a microphone call open forever).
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
- **PHI in titles and URLs:** titles stay recorded by decision. They may contain patient names. Local-only: they sit in the encrypted local store and may appear in EOD files saved by the employee; accepted on 10 Dec 2026 because reports stay internal. The consent text must say titles are recorded. (If central storage returns: encrypted server disk, access logged, backups encrypted.)
- **EOD is the employee's own document:** it can be edited freely by design; the app's local record of the day and of each saved EOD version is the reference if questions come up. Nothing reaches a manager unless the employee sends it.
- **Local-only data loss:** a reinstalled or replaced PC loses its history (no central copy). Accepted for now.
- **Self-hosting:** uptime, security patches and backups are now our job. A tested restore is part of S11.
- **Personal devices:** consent and local labour law; tracking must stop fully on Stop / Sign Out.
- **Topmost window** can be covered by other topmost or full-screen apps (accepted: remind only).
- **Unsigned installer:** SmartScreen warnings until code signing is bought.
