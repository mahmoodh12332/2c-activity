# 2C Activity: product plan

Sources:
- 08 Dec 2026 meeting (prototype review).
- "Build feature list" (Time Doctor parity review for remote healthcare teams), merged 10 Dec 2026.
- Answers given on 10 Dec 2026.
- 11 Dec 2026 meeting (architecture and MVP scope: three data sources, multi-tenant, admin panel per tenant).
- MVP plan agreed with the product owner on 13 Dec 2026: [2C Activity: MVP plan and timeline](https://claude.ai/artifact/MY61USgqJSRkffCBa5swih).
- Answers on 14 Dec 2026 (Q8, Q11, Q24–Q26: super admin, organizations and client keys).
- The existing v0.2.0 codebase.

Owner: Fahad. 2C Health API endpoints and tokens: Imran.

Working docs: [API contract](API_CONTRACT.md) (shared by both tracks) · [Dev 1 brief: server + admin panel](tracks/DEV1_SERVER_ADMIN.md) · [Dev 2 brief: desktop](tracks/DEV2_DESKTOP.md).

## 1. Decisions made

> **Direction change, 13 Dec 2026: client-server MVP, multi-tenant, on AWS.** This replaces the local-only plan of 10 Dec 2026 (Session T). The Windows desktop app records each employee's work and sends it to a multi-tenant server on AWS. The employee signs in with 2C Health credentials; the server verifies them with the 2C login API and creates or maps the user in its own database. The employee writes the EOD report by hand in the app, with the day's activity beside it for reference; sign-out checks that today's EOD is done. Admins open `https://{existing url}/{tenant}` and see one row per user per day with three columns: desktop activity, EOD report, 2C work-session data. 2C Health is tenant 1. A super admin creates organizations (tenants) and a client key for each; the desktop app uses its client key to identify its organization and load that organization's configuration from the server. The EOD is stored on the server and the employee can create or edit it for the last 7 days. Claude Code builds the MVP; two developers review and decide; DevOps sets up AWS and the URL in parallel. Go-live target: 13 Jan 2027.

| Decision | Answer | What it means for the build |
| --- | --- | --- |
| Architecture | **Client-server, multi-tenant** (13 Dec 2026; replaces local-only of 10 Dec) | Every record carries its tenant. 2C Health is tenant 1; a second tenant (e.g. Cenexa) must fit without a new data model |
| Hosting | **AWS, BAA already in place** (13 Dec 2026) | Container service + PostgreSQL with encryption at rest, backups, monitoring. DevOps configures it and the existing URL |
| URL | **Existing URL; admin panel at `/{tenant}`, API at `/api`** | Tenant taken from the URL path in the admin panel |
| Organizations and client keys | **A super admin creates organizations and a client key for each** (Q26, 14 Dec 2026) | The desktop sends its client key; the server resolves the organization and returns its configuration (login method, settings). Keys can be revoked and replaced. Super admin is a platform role above tenant admins |
| Employee login | **Server verifies with the tenant's login API** (2C login API for 2C Health) | Desktop sends credentials to our server; server calls 2C, then creates or maps the user and issues its own tokens. Each tenant has its own login adapter |
| Admin login | **Own admin accounts on the server** | Separate from employee login. First admins: 2 named by the product owner + 1 emergency (break-glass) account |
| Data sources in the report | **Desktop activity, EOD report, 2C work-session data** (11 Dec meeting) | External data is converted to a standard format (task, time spent, optional facility) so every tenant fits one report |
| Organization-specific roles | **Not recorded, reported or filtered** (13 Dec 2026) | 2C's CM, CF etc. exist only at 2C; the Daily Report filters by single user, all users and date range only |
| EOD report | **Written by the employee in the desktop app**, day's activity shown beside it | Fields: tasks with time spent, roadblocks, plan for tomorrow. Stored on the server, each saved version kept. The employee can create or edit the EOD of any of the last 7 days (Q24, 14 Dec 2026); older days are read-only |
| Sign-out | **No reason asked; checks that today's EOD is done** (13 Dec 2026) | If the EOD is missing, Stop / Sign out opens the editor first. Automatic sign-outs (idle, lock, sleep) don't wait for it: a missing EOD can be written later, within 7 days. Pause keeps its reasons |
| Settings | **From the server**, per tenant (admin Settings page) | Replaces both `settings/main` in Firestore and the installer settings file planned on 10 Dec |
| Patient data (PHI) | **Covered by the existing AWS BAA** | Encryption at rest, access logging, raw activity kept 90 days; domain-only URLs stay available as a setting |
| On-top login window | **Remind only** | Topmost window re-asserted on a timer; no kiosk mode, no OS lock |
| Devices | **Company and personal/contractor PCs** | No device management. Watchdog and auto-start work per user, without admin rights |
| Platforms | **Windows only** | |
| Auto-logoff | **Ends the tracker session only** | Never locks the PC or the EHR |
| Idle threshold | **Set by admin in Settings** | One setting drives idle, warning and logoff |
| Idle minutes before logoff | **Discarded** | Session cut back to the last input |
| Screen capture | **None at all** | Never built |
| Window titles and URLs | **Recorded, full URLs** (Q14, Q19) | Per-app exclusion stays; domain-only is an admin setting |
| Timer start | **Starts on login** (Q1) | No separate Start press after login; Start is the "resume" after a pause |
| Activity level | **Active seconds per minute** (Q4) | No global keyboard hook |
| Desktop controls | **Taskbar icon: Pause (with reason) / Resume / Stop / Sign out** | Desktop shows no settings |
| Auto-start on boot | **Yes** | Already built; kept |
| Break reasons | **Break, Lunch, Meeting (offline), Other; admin-editable** (Q3) | Pause asks for a reason; pauses last until Resume |
| Outside work hours | **Tracked, marked "after hours"** (Q5) | Reports show after-hours time |
| Warning length and call cap | **60 s warning; calls postpone sign-out for up to 120 min** (Q13) | Both are admin settings; the cap applies to every kind of call |
| Code signing | **Certificate bought before the pilot** | No SmartScreen warning for pilot users |

## 2. Admin panel

The existing Angular admin panel (`apps/admin-web`) keeps its look and moves from Firebase to the server API, under `/{tenant}`.

| Page | In the MVP | Notes |
| --- | --- | --- |
| Platform (super admin) | Yes | Outside any tenant (default path `/platform`, Q27): create organizations, create / revoke client keys, create each organization's first admin |
| Sign-in | Yes | Own admin accounts on the server |
| Team | Yes | Live status (active, idle, paused, offline), "Doing now", day start, last seen, calls, team active time today |
| Person | Yes | Day timeline, apps, websites with pages, window titles, calls, app events, idle and paused totals, 30-day chart, CSV |
| **Daily Report (new)** | Yes | One row per user per day; columns Desktop activity · EOD report · 2C work session; filters single user, all users, date range; CSV |
| Users | Yes | List, add, disable/enable; employee passwords belong to 2C Health (Q18) |
| Settings | Yes | Everything the desktop reads: what is tracked, URL mode, exclusions, timing, retention, work hours, desktop policy, call patterns, break reasons |
| Reports (range totals) | After the MVP | The Daily Report covers the MVP need |
| Alerts | After the MVP | Offline / not started / inactivity / EOD missing / app killed / sync failed |
| Audit log | After the MVP | Admin actions are already recorded by the server in the MVP; only the page waits |

## 3. Server stack

| Layer | Choice | Why |
| --- | --- | --- |
| Hosting | **AWS** (existing account with BAA): container service + managed PostgreSQL | Already available and covered by the BAA |
| Database | **PostgreSQL 16**, every table keyed by `tenant_id` | Multi-tenant in one database; strong reporting SQL; JSONB for page/title lists |
| API | **Node.js + TypeScript (Fastify)**, typed SQL with **Drizzle ORM**, versioned migrations | Same language as today; reuses `packages/shared` |
| Background jobs | **pg-boss** (queue and cron in Postgres) | Nightly 2C work-session import, retention cleanup; no extra service |
| Live status | Heartbeat API; Server-Sent Events if polling is not enough | Replaces Firestore listeners on Team and Person |
| Auth | Desktop: **client key** (identifies the organization) + employee credentials via the tenant login adapter (2C login API) → our **JWT** (short access + refresh token). Admins and super admins: own accounts, hashed passwords, roles in the database | Replaces Firebase Auth. Client keys are stored hashed; a key identifies an organization, it is not a password |
| Web | Admin panel served under `/{tenant}`, API under `/api`, installer updates under `/updates` | One domain, the existing URL |
| Desktop offline store | Keep the existing DPAPI-encrypted queue | It works; uploads now go to the API |

Standard data model for external data (`external_activities`): tenant, user, day, source, task, time spent (seconds), optional facility, source id (primary key with tenant, so re-imports don't duplicate). 2C's User Work Session report is the first source; a `sync_runs` table logs every import.

Removed: Firebase Auth, Firestore, security rules, Cloud Functions, Hosting (`functions/`, `firestore.rules`, rules tests). Prototype Firebase data is not migrated (Q11).

## 4. Feature traceability

Status: Done = built in an earlier session · MVP = built in the MVP (session id from section 6) · After MVP.

### Session requirement 1: credential login with automatic logoff on inactivity
| Sub-feature | Priority | Status |
| --- | --- | --- |
| Login with 2C Health credentials, verified by the server | Must | MVP (Server-Session 2, Client-Session 1) |
| OS-level idle detection, admin threshold | Must | Done |
| Warning countdown with "Still here" (60 s), topmost on every monitor | Must | Done (Session 5) |
| Call and meeting exemption (microphone in use, capped) | Should | Done (Sessions 4, 5) |
| Idle time discarded back to the last input on logoff | Must | Done (Session 5) |
| Logoff on sleep, lid close, OS lock, user switch | Must | Done (Session 5) |
| Upload before logoff, offline-safe | Must | Done (Session 5); to the server API since Client-Session 2 |
| Audit list of login, logoff, timeout (time, device, reason) | Must | Done (Session 5); employee view kept, admin Audit page after MVP |

### Session requirement 2: login window stays on top after logout
| Sub-feature | Priority | Status |
| --- | --- | --- |
| Always-on-top login window on every monitor, hot-plug handled | Must | Done (Session 6) |
| Watchdog restarts the app + "app killed" event | Should | Done (Session 6) |
| Accessibility; password field hidden from capture | Must | Done (Session 6) |
| True workstation block | Could | Won't build (remind only) |

### Parity checklist
| Feature | Priority | Status |
| --- | --- | --- |
| Timer (start on login, pause with reason, stop), nothing captured while paused | Must | Done (Session 5) |
| App and website usage, page and window titles | Must | Done |
| Activity level, microphone meetings, internet outages | Should | Done (Session 4) |
| Employee-written EOD with activity reference; EOD check at sign-out | Must | Done in the desktop (Client-Session 3); server side Server-Session 3 |
| Daily Report merging desktop, EOD and 2C data | Must | MVP (Server-Session 6, Server-Session 7) |
| Team and individual dashboards | Must | MVP (Server-Session 5) |
| Export CSV | Must | MVP (Server-Session 7); XLSX/PDF after MVP |
| Inactivity and offline alerts | Must | After MVP |
| Manual time entry, labelled / approval | Must | After MVP |
| Leave tracking | Must | After MVP |
| Productive/unproductive app ratings by group | Should | After MVP |
| Automatic mapping of activity to tasks | Should | After MVP (11 Dec meeting's key challenge; MVP shows the sources side by side) |
| Unusual activity detection, executive dashboard, AI summaries/chat | Could | After MVP |
| Linux / Chrome app | Could | Won't build (Windows only) |

## 5. Architecture notes

1. **One idle engine:** at the admin threshold a topmost warning shows a 60 s countdown with **Still here**. At zero: cut the session back to the last input, flush the queue, write a `timeout` session event, show the login window. Lock, sleep, lid close and user switch end the session at once. An active microphone postpones logoff up to an admin cap.
2. **Activity level:** sample "any input since last check" every second; store active seconds per minute on each session.
3. **Session events:** login, logoff, timeout, lock, sleep, user switch, app killed, connectivity lost/restored, with device id, name and reason.
4. **Watchdog:** a per-user Windows Scheduled Task (no admin rights) restarts the app; an unclean previous exit is logged as `app_killed`.
5. **Ingestion is idempotent:** the desktop keeps generating record ids; the API inserts with `ON CONFLICT DO NOTHING` per tenant.
6. **Tenant isolation:** the desktop's tenant comes from its client key (before login) and then from its token; admins' from the URL path + admin token; only the super admin works across tenants. Every query is scoped by `tenant_id`; API tests prove one tenant cannot read another's rows.
7. **Login adapters:** a `TenantLoginAdapter` interface; `TwoCHealthLoginAdapter` first. A `WorkSessionSource` interface for external data; 2C mock first, real API when delivered.
8. **Only common fields:** nothing tenant-specific (such as 2C roles) goes into the shared schema or the report.
9. **Secrets** (2C tokens, JWT keys) in AWS-managed secrets, never in the repo or the desktop app.

## 6. Sessions

> **Status 14 Dec 2026: MVP plan (13 Dec).** Finished: Sessions 0, 4, 5, 6, T; Client-Sessions 1, 2 and 3. The old Sessions 1–3 and 7–12 and the local-only Session L are replaced by the MVP sessions below; what they held that is not in the MVP is listed under "After the MVP". MVP sessions are numbered 1, 2, 3… per track, in the order they run: **Server-Session 1–8** (Dev 1), **Client-Session 1–5** (Dev 2) and **DevOps 1** run in parallel, then **Test 1–4**. (The [MVP plan doc](https://claude.ai/artifact/MY61USgqJSRkffCBa5swih) for the product owner uses the short forms S1, C1, D1, T1 for the same sessions.) Earlier sessions keep their old names: "Session 4" etc. A session = one feature written and tested by Claude Code, reviewed by a developer, about half a day.

Each session ends with tests and typecheck passing, its manual test cases created or updated in the track's QA workbook (`docs/manual-tests/QA_DEV1_SERVER_ADMIN.xlsx` / `QA_DEV2_DESKTOP.xlsx`, rule of 14 Dec 2026), a summary in `docs/SESSION_LOG.md`, and the next session's prompt. Pushing happens only on request (`CLAUDE.md`). The two tracks meet only at the [API contract](API_CONTRACT.md): the server implements it, the desktop calls it, and a change to it is agreed by both developers first.

### Finished
- [x] Session 0: Discovery and plan
- [x] Session 4: Tracking engine (activity level, microphone calls, internet outages, URLs/titles, exclusions)
- [x] Session 5: Timer, breaks, automatic logoff and session audit
- [x] Session 6: Always-on-top login window and watchdog
- [x] Session T: rules tests, rules deployed, installer built, local-only plan (now replaced)

### DevOps 1: AWS environment and URL (DevOps, 14–18 Dec)
- [ ] AWS container service, PostgreSQL with encryption at rest, backups, monitoring, secrets
- [ ] Existing URL: DNS, HTTPS, routing of `/api`, `/{tenant}`, `/updates`
- [ ] Deploy pipeline from `main` to a test environment, then production
- Until done, the test server runs on a temporary AWS address

### Server-Session 1: Foundation (Dev 1, 14 Dec)
- [ ] Contract files, first thing in the session (Dev 2 builds against them): `packages/shared/src/records.ts` (record shapes, `OrgSettings`, `SessionEndReason`, `UserStatus` moved unchanged from `types.ts`, no Firebase import; `types.ts` re-exports them so existing imports keep working) and `packages/shared/src/api.ts` (request/response types from the [API contract](API_CONTRACT.md))
- [ ] `apps/server`: Fastify + TypeScript, Drizzle schema and migrations: tenants, client_keys, users (with external user id per tenant), devices, activities, application_logs, browser_logs, calls, app_events, eod_reports (one row per saved version), external_activities, sync_runs, settings, admin_users, audit_logs
- [ ] Every tenant table keyed by `tenant_id`; 2C Health seeded as tenant 1 with one client key, plus one super admin account (seed script; the key and password are printed once, never committed)
- [ ] Carry-over from Sessions 4–6: `activities.active_sec` + `active_minutes`, `calls.app` and provider `other`, internet event types, `app_events.device_id` / `device_name`, the session event types, `app_killed`
- [ ] `docker-compose.yml` for local development (postgres + api)

### Server-Session 2: Logins (Dev 1, 15 Dec)
- [ ] Client keys: `GET /api/v1/client/config` resolves the organization from the `X-Client-Key` header and returns its configuration; unknown or revoked keys are refused
- [ ] Employee login: desktop (client key + credentials) → server → `TwoCHealthLoginAdapter` (2C login API) → user created or mapped → JWT access + refresh tokens
- [ ] Sign-in failures handled (wrong password, 2C unreachable, rate limited), with session events
- [ ] Admin accounts: own login, hashed passwords, roles (`super_admin`, `admin`), 1 emergency account; tenant from the URL path
- [ ] Tenant isolation tests

### Server-Session 3: Desktop-facing APIs (Dev 1, 16 Dec)
- [ ] Idempotent batch upload of activity and events; heartbeat / live status
- [ ] Settings per tenant (same fields and defaults as today)
- [ ] EOD: create or edit for any of the last 7 days (older days read-only), every version kept, "is today's EOD done" check
- [ ] The employee's own day (`GET /api/v1/me/days/{day}`): apps, sites, calls, timeline and totals, used as the reference beside the EOD editor
- [ ] Admin actions written to `audit_logs`

### Server-Session 4: Admin panel on the server (Dev 1, 17 Dec)
- [ ] Replace `core/data.ts`, `core/live.ts`, `core/firebase.ts` and the callables with an API client; pages unchanged
- [ ] Routing under `/{tenant}`; admin sign-in against the server

### Server-Session 5: Core admin pages on server data (Dev 1, 17–18 Dec)
- [ ] Team, Person, Users, Settings working on server data (section 2)

### Server-Session 6: 2C work-session import (Dev 1, 18 Dec)
- [ ] `WorkSessionSource` interface; 2C mock with the agreed format; conversion to `external_activities` (task, time spent, facility)
- [ ] Nightly pg-boss job + manual re-run for a date range; `sync_runs` log
- [ ] Real 2C API connected when Imran delivers it (about 1 session, separate)

### Server-Session 7: Daily Report (Dev 1, 21–22 Dec, 2 sessions)
- [ ] One row per user per day: Desktop activity · EOD report · 2C work session
- [ ] Filters: single user, all users, date range; CSV export

### Server-Session 8: Platform area for the super admin (Dev 1, 21–22 Dec)
- [ ] Super admin sign-in at `/platform` (Q27)
- [ ] Organizations: list, create (name, URL slug, login method), disable
- [ ] Client keys per organization: create (shown once, stored hashed), list (last 4 characters, created, last used), revoke
- [ ] Create an organization's first admin account
- [ ] Every action written to `audit_logs`

### Client-Session 1: Desktop server client and login (Dev 2, 14 Dec)
- [x] API client in the main process; login through the server, keeping the Session 6 sign-in window, consent and Session 5 sign-out flow
- [x] Tokens stored with DPAPI (`safeStorage`)
- [x] Client key read from the install config (Q28); `GET /client/config` loads the organization and its settings; no or revoked key → a clear "this computer is not set up for an organization" screen
- Built against `docs/API_CONTRACT.md` and a local mock API (`apps/desktop/scripts/mock-api.mjs`): Dev 1's `api.ts` / `records.ts` were not pushed yet. Desktop copy of the contract shapes: `apps/desktop/src/common/contract.ts` (to be replaced by `@shared` imports)

### Client-Session 2: Upload and Firebase removal (Dev 2, 16 Dec)
- [x] Encrypted queue uploads to the API in batches every 60 s (setting), retries, offline-safe flush before logoff
- [x] Remove Firebase from the desktop, `functions/`, rules and hosting config; remove the Session 5 remote end-session / removed-computer handling (after MVP)
- Also: `POST /me/heartbeat` every 60 s and on state changes, settings refresh through `GET /me/settings`, connectivity probe pointed at the server, records of old Firebase user ids dropped once. Built against the contract copy and the mock (Dev 1's contract files not pushed yet)

### Client-Session 3: EOD in the desktop (Dev 2, 17–18 Dec, 2 sessions)
- [x] EOD editor: tasks with time spent, roadblocks, plan for tomorrow; the day's apps, sites, calls and timeline shown beside it
- [x] Saved to the server, versions kept; the EODs of the last 7 days can be opened and edited (missing ones written late); older days read-only
- [x] Stop / Sign out checks that today's EOD is done and opens the editor if not; no sign-out reason. Automatic sign-outs don't wait for it
- Both parts done in one session (14 Dec); the second half-day is free for review fixes. Built against the contract copy and the mock (Dev 1's contract files not pushed yet). The EOD has its own window; unsaved text is kept in memory only (not on disk); a report needs at least one task with a title

### Client-Session 4: Installer and updates (Dev 2, 21 Dec)
- [ ] Each build gets its own version number (e.g. 0.3.0-test.1), so a stale install is noticed
- [ ] The installer takes the organization's client key (Q28); update channel served from `/updates`
- [ ] Code signing once the certificate arrives

### Client-Session 5: Fixes from review (Dev 2, 22 Dec)

### Test 1: Hardware tests on real PCs (Dev 2, 23–24 Dec)
- [ ] The cases in `docs/manual-tests/QA_DEV2_DESKTOP.xlsx` ("Desktop": Sessions 4–6 and Client-Sessions 1–3; "Integration" once the test server exists)

### Test 2: End-to-end, security and patient-data review (both, 28–31 Dec)
- [ ] Desktop → server → admin panel on the test environment; tenant isolation; PHI handling (encryption, access logging, retention); fixes
- [ ] Final consent text (titles, URLs, activity level, microphone in use, data sent to the company's server, no screen capture), `CONSENT_VERSION` bump

### Test 3: Pilot (both + 3–5 employees, 4–8 Jan 2027)

### Test 4: Go-live (both + DevOps, 11–13 Jan 2027)
- [ ] Fixes from the pilot, production deploy, restore-from-backup check, admin guide, release notes, README

### After the MVP
- Alerts page (offline, not started, inactivity in work hours, EOD missing, app killed, sync failed) and Audit log page
- Range Reports page, XLSX and PDF exports with generated-at / generated-by stamps
- Second tenant (e.g. Cenexa) with its own login adapter and work-session source
- Automatic mapping of desktop activity to tasks
- Manual time entry and approval, leave
- Groups and productive/neutral/unproductive app ratings
- Remote "end session" and device revoke (built in Session 5 against Firebase; port to the server)
- Employee self-service view of past days
- AI chat, scheduled AI summaries with approval, unusual activity detection, executive dashboard

## 7. Open items

### Questions (each has a proposed default so work can continue)

| # | Question | Proposed default | Needed by |
| --- | --- | --- | --- |
| Q27 | Path of the super admin's Platform area on the existing URL | `/platform` (reserved: no organization may use that slug, nor `api` or `updates`) | Server-Session 8 |
| Q28 | How does the client key reach each PC? | One installer for everyone; the key is set at install (installer option / command-line switch for IT) and written to `C:\ProgramData\Activity Monitor Pro\client.json`; if missing, the app asks for it once on first start | Client-Session 1, Client-Session 4 |
| Q29 | Real 2C work-session API: endpoint, sample response, service credential, delivery date (Imran) | Mock data for now (Q25); connect when delivered (about 1 session) | Go-live |

Answered on 10 Dec 2026: Q0, Q1, Q2, Q4, Q14, Q17. Session 4: Q19. Session 5: Q3, Q5, Q13. Answered on 14 Dec 2026: Q8 (no import of past EODs from the Google Sheet), Q11 (start clean, no Firebase data migrated), Q24 (EOD stored on the server; the employee can create or edit the EOD of the last 7 days, so automatic sign-outs don't wait for it), Q25 (work on mock 2C work-session data for now), Q26 (a super admin creates organizations and a client key for each; the desktop identifies its organization with the key and loads its configuration from the server). Answered in the MVP plan (13 Dec 2026): Q0a/Q0b (AWS with BAA, existing URL, DevOps), Q6 (EOD edit window; changed on 14 Dec to the last 7 days, Q24), Q7 (EOD-missing alert: after the MVP, with the Alerts page), Q9 (no 2C role mapping; admins have own accounts), Q10 (one emergency admin account), Q12 (2C User Work Session report), Q15 (multi-tenant, 2C Health first), Q16 (manual time after the MVP), Q18 (employee passwords belong to 2C; admins have own accounts), Q20 (the server calls the 2C login API), Q21 (settings from the server), Q22 (updates served from `/updates` on the existing URL), Q23 (raw activity kept 90 days).

### Still to provide (by 31 Dec 2026)
- Names of the 2 admin accounts for 2C Health (product owner)
- Names of the 3–5 pilot employees (product owner)
- Code-signing certificate (product owner)

### Follow-ups from finished sessions
- **Manual QA workbooks (new rule, 14 Dec 2026, both tracks; FYI Dev 1):** every session creates or updates its manual test cases in its track's workbook before it is pushed (CLAUDE.md). One workbook per track so each file has one writer (git cannot merge Excel files). `docs/manual-tests/QA_DEV2_DESKTOP.xlsx`: 171 desktop rows (Sessions 4–6 imported from the Markdown checklists, each marked Yes / Changed / Not in MVP; Client-Sessions 1–3 new) and 10 integration rows (Blocked until the test server). **Dev 1:** `docs/manual-tests/QA_DEV1_SERVER_ADMIN.xlsx` has only an example row (EX-1): add the cases from Server-Session 1 on, delete the example, and consider adding the same step to `docs/tracks/DEV1_SERVER_ADMIN.md`.
- **Manual hardware tests (from Session T, not yet run) → Test 1.** The Session 6, 4 and 5 checklists in `docs/manual-tests/`. First quit every "Activity Monitor Pro" process, install the current build, and check that the installed bundle is the new one (the app log shows `[guard]` lines; `%LOCALAPPDATA%\Programs\Activity Monitor Pro\resources\app.asar` has today's build time). The first attempt ran on a pre-Session 6 build: **retest C1, D1 and F2 first**. If Snagit still captures while Snipping Tool shows black, document it as a Snagit limitation. Firebase admin and Cloud Functions steps are replaced by the server equivalents. Extra hardware: second monitor, second PC for RDP, laptop (lid, battery), non-admin account, Teams/Zoom. Most important in the Session 4 list: B6 (a program that crashes during a call must not leave a microphone call open forever).
- **Consent re-acceptance:** `CONSENT_VERSION` is 4; Test 2 bumps it for the final text (data now goes to the company's server).
- **Queued records of a signed-out user:** records wait in the encrypted queue until the same user signs in again on that PC (uploads run again since Client-Session 2). Check this in Test 1.
- **From Client-Session 1 (desktop):**
  - **Switch to the contract files** when Dev 1 pushes `packages/shared/src/api.ts` and `records.ts`: import from `@shared`, delete `apps/desktop/src/common/contract.ts` (it also holds the `/ingest`, `/me/heartbeat` and `/me/settings` shapes since Client-Session 2, and the EOD and day shapes since Client-Session 3), fix any differences. Still not pushed at the end of Client-Session 3 (next: Client-Session 4).
  - **Server-ended session (to agree with Dev 1):** when the server refuses the refresh token, or refuses the client key while someone is signed in, the desktop ends the tracker session with the reason `remote` ("Your administrator ended your session"). Is a separate `SessionEndReason` wanted?
  - **`consentVersion` in `/client/config` (to agree with Dev 1):** the desktop shows its own `CONSENT_TEXT` and requires its own `CONSENT_VERSION` (4); the server's `consentVersion` is stored but not used. Proposal: the server value is the minimum version the organization requires, and the desktop needs a text at least that new.
  - **Production server address:** `PRODUCTION_API_BASE_URL` in `apps/desktop/src/main/server/clientConfig.ts` is empty until DevOps 1 gives the URL; until then installed builds need `baseUrl` in `client.json` or typed on the first-start screen (Client-Session 4).
  - **Installer (Client-Session 4):** write `C:\ProgramData\Activity Monitor Pro\client.json` as `{ "clientKey": "…", "baseUrl": "https://…/api/v1" }` (UTF-8, BOM allowed). If this user cannot write there, the app saves a key typed on first start in `%APPDATA%\Activity Monitor Pro\client.json`; the newer of the two files wins.
  - **Test 1 additions:** first start without `client.json` (key screen, wrong key, revoked key), sign-in errors (wrong password, disabled user, 2C unreachable, rate limited), restart while signed in (stays signed in, also offline), every sign-out reason reaching `POST /auth/logout`, the setup screens with the sign-in guard on top, proxy PCs (the app uses Chromium's network stack and the Windows proxy settings).
  - **"Forgot password" removed** from the sign-in window: passwords belong to the organization (Q18). If 2C Health has a reset page, its link could come from `/client/config` (contract change).
- **From Client-Session 2 (desktop):**
  - **Root `firebase` dev dependency, types only (Dev 1):** `firebase` left the desktop, but `packages/shared/src/types.ts` still has `import type { Timestamp } from 'firebase/firestore'` (Dev 1's Firestore types), and both the desktop and the admin-web typecheck resolve it from the root `node_modules`. It is now a root devDependency; remove it from the root `package.json` when the Firestore types leave `types.ts` (after Server-Session 4).
  - **Firebase deploy scripts removed (Dev 1, FYI):** `deploy:admin`, `deploy:rules`, `deploy:functions`, `emulators`, `test:rules` and `scripts/stage-updates.mjs` went with `firebase.json`, `.firebaserc` and `.env.example`, so the admin panel can no longer be deployed to Firebase Hosting from this repo (it leaves Firebase in Server-Session 4). `build:admin` and `dev:admin` are unchanged. `packages/shared/src/firebase.ts` (the desktop renderer's Firebase setup, used by nobody since Client-Session 1) was deleted too.
  - **Health URL (to agree with Dev 1):** the connectivity probe sends `HEAD` to the API base URL; any HTTP answer counts, no key sent. Proposal: `GET /health` in the contract (no client key, 204), then the probe uses it.
  - **Server user ids (to agree with Dev 1):** records queued under old Firebase user ids (28 letters and digits) are dropped once after the update. Server user ids must never look like that (the contract's `u_…` is fine).
  - **Update feed (Client-Session 4):** the installer's `publish` URL and `updater.ts` still point at `https://desktop-activity.web.app/updates` (Firebase Hosting) until the `/updates` channel exists.
  - **README is still the Firebase version:** rewrite in Test 4 (planned).
  - **Test 1 additions:** upload while offline, then online again (records sent within a minute, timer window "All records uploaded"); every sign-out sends the queue before `POST /auth/logout`; quit and update upload first; a settings change in the admin panel reaches a signed-in desktop within about a minute (heartbeat → `GET /me/settings`); after upgrading a PC from 0.2.0, the app log shows the old Firebase records dropped once.
- **From Client-Session 3 (desktop):**
  - **`version_conflict` body (to agree with Dev 1):** proposal: the latest EOD in `error.details.latest`. The desktop also accepts `details.eod` or the EOD as `details`, and otherwise loads it with `GET /me/eod/{day}`.
  - **Empty day (to agree with Dev 1):** `GET /me/days/{day}` for a day without records → 200 with zero totals and `firstStartedAt` / `lastEndedAt` null (the contract example shows numbers only). The desktop also treats `not_found` as an empty day.
  - **EOD limits (to agree with Dev 1):** the desktop caps 50 tasks, title 200, task notes 1000, roadblocks / plan / notes 4000 characters, minutes 0–1440, and requires at least one task with a title. The server's `validation_failed` rules must accept at least that (minutes 0, empty text fields).
  - **FYI Dev 1:** records being uploaded at that moment can be counted twice in the reference beside the editor for a moment; the server day carries no record ids to dedupe with.
  - **Running session not in the reference:** the app in focus shows only when its session closes (switching to the EOD window usually closes it).
  - **Drafts:** kept in memory only (they may hold patient data); lost when the app quits or restarts. A DPAPI-encrypted draft file is possible after the MVP if employees ask.
  - **Test 1 additions:** Stop with today's report missing, then saved (both windows offer to sign out); saves from two PCs (conflict, **Combine both**); Stop while offline (**Sign out anyway**); a late report for an earlier day; an older day read-only; an automatic sign-out (lock) with the EOD window open (window closes, draft back after signing in again); no report text in the app log.
- **Microphone in Store apps:** Store apps are reported by package name (e.g. `msteams`). Exclusion works with the package name, or with the exe names in `PACKAGE_EXES` (`trackers/microphone.ts`). Add others if admins need them.
- **Watchdog startup cost:** every 5 minutes the task starts a second copy that exits at once (single-instance lock). If that is noticeable on slow PCs, consider a tiny launcher exe after the MVP.

### Dev 2: waiting on Dev 1 (check and switch when their work lands)

Status 14 Dec 2026 (after Client-Session 3): Dev 1 has pushed nothing yet. **Nothing blocks the desktop's coding:** every call is in [API_CONTRACT.md](API_CONTRACT.md), and the desktop builds against the contract copy (`apps/desktop/src/common/contract.ts`) and the mock (`apps/desktop/scripts/mock-api.mjs`). **Blocked:** proving it against the real server, and Test 1's login / upload / EOD checks on real PCs, until Dev 1 (Server-Sessions 1–3) and DevOps 1 give a test server.

| Dev 1 work | Blocks Dev 2? | Dev 2 meanwhile | Check when it lands (Dev 2) |
| --- | --- | --- | --- |
| `packages/shared/src/api.ts`, `records.ts` (Server-Session 1) | No | Contract copy in `common/contract.ts` | Switch imports to `@shared`, delete `contract.ts`; diff every field against the copy (names, optional fields, `OrgSettings` without `updatedAt`/`updatedBy`, `SessionEndReason`, `UserStatus`). Report differences to Dev 1, don't "fix" their side |
| `GET /client/config`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/me/consent` (Server-Session 2) | No (mock) | Mock with the contract's errors | Point a dev build at the test server (`client.json` `baseUrl`). Check: times in ms; refresh rotates the pair; the error codes and statuses the desktop maps (`invalid_client_key`, `client_key_revoked`, `token_expired` 401, refresh refused as `unauthorized`/`forbidden`/`user_disabled`, `invalid_credentials`, `user_disabled`, `upstream_unavailable` 502, `rate_limited` 429 + `Retry-After`); a token of another tenant is refused; a real 2C Health test account signs in (Imran) |
| `POST /ingest` (Server-Session 3) | No (mock) | Mock accepts / dedups / rejects | Every record shape the desktop sends is accepted: all 5 collections, `active_sec`/`activeMinutes`, call `app` + provider `other`, `app_events` with `deviceId`/`deviceName`, the Session 5 session events, `internet_lost`/`internet_outage`, `app_killed`, `consent_accepted`. Every id comes back in `accepted`, `duplicate` or `rejected`; a resend is `duplicate`. **Body size:** 500 browser records with 15 pages each can pass 1 MiB (Fastify's default `bodyLimit`); agree a limit (e.g. 10 MiB), otherwise the desktop must split a batch on 413 (now it retries the same batch forever) |
| `POST /me/heartbeat`, `GET /me/settings` (Server-Session 3) | No (mock) | Mock bumps `settingsVersion` | Saving settings in the admin panel raises `settingsVersion`, and a signed-in desktop applies it within about a minute; `/me/settings` returns the full `OrgSettings`; the Team page shows active / idle / paused / offline from the heartbeats; the server's rate limits allow one heartbeat a minute and one upload a minute per PC |
| `GET /me/eod*`, `PUT /me/eod/{day}`, `GET /me/days/{day}` (Server-Session 3) | No (mock; EOD built in Client-Session 3) | EOD editor and sign-out check built on the mock | 7-day window judged in the user's time zone (`eod_locked`); `version_conflict` with the latest EOD in `error.details.latest`; `not_found` for a day without an EOD (the sign-out check relies on it); `/me/days` totals in seconds, sort order and limits as in the contract, and an empty day as 200 with null first/last (the desktop adds its queued records to it); EOD limits at least the desktop's (open items) |
| Agreements (no code waits on them; defaults in use) | No | Defaults below | `SessionEndReason` for server-ended sessions (desktop uses `remote`); meaning of `consentVersion` in `/client/config`; `GET /health` for the probe (now `HEAD` on the base URL); server user ids never 28 letters and digits (the Firebase-record drop); root `firebase` dev dependency removed with the Firestore types (after Server-Session 4); Client-Session 3: `version_conflict` body, empty `/me/days`, EOD limits |
| Test server (DevOps 1) and production URL | **Yes for Test 1** (login / upload / EOD on real PCs); Session 4–6 hardware checklists can run before | Mock on the test PC (`npm run mock-api`, `http://127.0.0.1:4010/api/v1`) | Set `PRODUCTION_API_BASE_URL` (`server/clientConfig.ts`); installer writes `baseUrl` (Client-Session 4); `/updates` feed URL for the installer and `updater.ts` |

### Dependencies (people)
- **Imran:** 2C login API (available), 2C work-session API, service credential, sample responses, test accounts
- **DevOps:** AWS environment and the existing URL (DevOps 1, 14–18 Dec)
- **Product owner:** admin names, pilot group, code-signing certificate
- **Account Manager:** pilot feedback from 2C Health
- **Mahmood:** handover of the Firebase project; it can be shut down after go-live

### Risks
- **2C work-session API late:** the third report column shows mock data at go-live. Agree the format in week 1; connect in about 1 session when delivered.
- **Review speed:** the plan assumes each Claude Code session is reviewed within about half a day; the holiday week absorbs up to 3 days.
- **URL not configured by 18 Dec:** the test server runs on a temporary AWS address meanwhile.
- **PHI on a central server:** titles and URLs may contain patient names. Covered by the BAA; encryption, access logging, 90-day retention, domain-only URL option. The consent text must say titles are recorded and sent to the company's server.
- **Pilot users unavailable in early January:** name the pilot group by 31 Dec.
- **Scope creep (automatic task mapping):** the MVP shows the three sources side by side.
- **Topmost window** can be covered by other topmost or full-screen apps (accepted: remind only).
- **Personal devices:** consent and local labour law; tracking must stop fully on Stop / Sign out.
