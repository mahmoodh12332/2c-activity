# Session log

One entry per session, newest at the bottom. Written at the end of each session, before any push.

Template:

```
## Session N: <title> (YYYY-MM-DD)
**Done**
- ...
**Tests** npm test: pass/fail · typecheck: pass/fail · rules: pass/fail/not run
**Not done / moved**
- ...
**Open items added or answered**
- ...
**Pushed** yes (commit <sha>) / no
```

## Session 0: Discovery and plan (2026-12-10)
**Done**
- Reviewed the 08 Dec meeting notes against the v0.2.0 code (desktop, admin web, functions, rules).
- Found that tracking, auto-start, own database and admin-only company settings already exist. Gaps: input-based active time, simplified UI, 2C Health login, 2C daily sync, EOD report, combined reports, AI chat.
- Wrote `docs/PLAN.md` (gap table, architecture decisions, Sessions 1 to 7, open questions Q1 to Q15, dependencies, risks).
- Wrote `CLAUDE.md` with the session workflow and push rules, and this log.

- Merged the "Build feature list" (Time Doctor parity review): recorded the 8 decisions, added a traceability table (feature → status → session), and reworked the plan into Sessions 1 to 9 (privacy and tracking engine, timer and auto-logoff, on-top login window and watchdog, 2C login, EOD/manual time/leave, 2C sync, dashboards and exports, release, AI and extras).

**Tests** not run (no code changed)
**Not done / moved**
- Nothing.

**Open items added or answered**
- Answered by the feature list: remind-only login window, company and personal devices, Windows only, logoff ends the tracker session only, admin-set idle threshold, idle minutes discarded, no screen capture.
- Open: Q0 (what "data hosted locally" means, and BAAs) blocks Session 4. Q1 to Q17 have proposed defaults.
- Answers received: Q0 data stored locally → self-hosted PostgreSQL + Node/Fastify API replaces Firebase (new Sessions 1–3, done before features); Q1 timer starts on login; Q2 Stop = EOD then sign out; Q4 active seconds per minute; Q14 titles recorded.
- Plan now has 12 sessions, an admin parity checklist (existing admin features kept unchanged), and a list of new admin actions by session.
- Local storage (Q0) to be confirmed with the product owner; Sessions 1–3 and 7–9 wait. Interim order: Session 6 → 4 → 5 (desktop-first).
- New open items: Q0a/Q0b (where the server runs, who maintains it), Q18 (Users page after 2C login), Q19 (full URLs vs domain default).
- One-page storage brief for the product owner written as a Claude Doc: https://claude.ai/artifact/BfoGwjet9cBsifXmfREZtt

**Pushed** yes (commit "Add product plan, working rules and session log (Session 0)")

## Session 6: Always-on-top login window and watchdog (2026-12-10)
**Done**
- Sign-in guard (`loginGuard.ts`): while signed out or on the consent notice, the main window turns into a compact topmost sign-in window on the monitor with the mouse. Every other monitor gets a small topmost "you are signed out" reminder with "Sign in on this screen". The windows are raised again every 15 s without taking focus, and monitors that are plugged in, unplugged or resized are handled. Remind only: nothing is locked. `AMP_LOGIN_GUARD=off` turns it off for development.
- Content protection on the sign-in, consent and reminder windows, so they show black in screenshots and screen sharing.
- Accessibility: labelled fields, focus on the first empty field, errors read out (`role="alert"`), full keyboard use, visible focus rings, Windows high-contrast styles, and a consent notice that can be scrolled with the keyboard.
- Watchdog (`watchdog.ts`): a per-user Scheduled Task that runs `--hidden --watchdog` every 5 min, with no admin rights and no battery condition. The app creates it after consent. Both installers delete it on uninstall. Checked on this PC from a non-admin shell, with a disabled test copy that was then deleted.
- Tamper detection (`runState.ts`): a run file in app data records clean exits (Quit, update, Windows shutdown, installer). An unclean previous run is queued as an `app_killed` event for the user who was signed in. If the admin allows Quit and the user quits, the watchdog respects that.
- `app_killed` added to shared types and Firestore rules (with a rules test). Cloud Function `onAppEventCreated` writes an alert to the existing `alerts` collection. The admin Alerts and Person pages label it "App closed unexpectedly". No new collections.
- Q17 confirmed: yes, with consent and clean uninstall. The consent text now mentions the watchdog, and `CONSENT_VERSION` is 2.
- Manual test checklist: `docs/manual-tests/session-6-login-window-watchdog.md` (multi-monitor, full-screen apps, capture, RDP, accessibility, watchdog).

**Tests** npm test: pass (54 tests; 23 new) · typecheck: pass · rules: not run (the Firestore emulator needs Java 11+; this PC has Java 8)
**Not done / moved**
- The manual checklist has not been run on real hardware yet. Added to PLAN open items.
- The S5 warning window will reuse the guard pattern and content protection. Noted in the S5 checklist.

**Open items added or answered**
- Answered: Q17.
- Added: run the S6 manual tests; install Java 11+ for the rules tests; consent re-acceptance because of v2; port the `app_killed` alert to the server in S2; watchdog start-up cost (possible launcher in S11).

**Pushed** yes (commit "Add on-top sign-in window and watchdog (Session 6)")
