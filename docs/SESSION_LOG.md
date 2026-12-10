# Session log

One entry per session, newest at the bottom. Written at the end of each session, before any push.
Each entry is the full session summary as shown to the user at the end of the session: what was built, results, differences from the plan, what is still open, and the next session's prompt.

Template:

````
## Session N: <title> (YYYY-MM-DD)

**Before starting:** <git state at the start; questions confirmed>

### What was built
- **<Feature>:** what it does, in plain words, and where the code is.
- ...

### Results
- `npm test`: pass/fail (<count>, <new>)
- `npm run typecheck`: pass/fail
- `npm run test:rules`: pass/fail/not run (<why>)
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
