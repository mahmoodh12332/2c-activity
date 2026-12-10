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
