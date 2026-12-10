# Working rules for this repo

The roadmap lives in [docs/PLAN.md](docs/PLAN.md). Finished sessions are recorded in [docs/SESSION_LOG.md](docs/SESSION_LOG.md).

## Session workflow (mandatory)

1. **Start of every session**
   - Read `docs/PLAN.md` (find the session you are asked to run, and its open items) and the latest entries in `docs/SESSION_LOG.md`.
   - Run `git fetch` and `git status -sb`. If there are uncommitted changes, or local commits not on `origin`, tell the user what is waiting and ask whether to push it before starting new work.
2. **During the session:** stay inside the session's scope. If new work comes up, add it to `docs/PLAN.md` under "Open items" or a later session; don't do it now.
3. **End of every session**
   - Run `npm test` and `npm run typecheck` (and `npm run test:rules` if `firestore.rules` changed). Report failures as they are.
   - Write the session summary, show it to the user, and append it to `docs/SESSION_LOG.md` (use the template there). The log entry is the full summary as shown to the user (what was built, results, differences from the plan, still open, next session prompt), not a shorter version.
   - Tick finished items in `docs/PLAN.md` and update the open items.
   - Show the user the ready-to-paste prompt for the next session, in a code block.
4. **Git push happens only when the user asks.** Never commit or push on your own.
   - Before pushing: show the session summary and make sure it is recorded in `docs/SESSION_LOG.md`.
   - Write the commit message as a rephrasing of the session summary:
     - subject line of 72 characters or less, imperative mood, e.g. `Add EOD report form and admin EOD page (Session 2)`
     - blank line, then at most 10 bullet lines wrapped at 72 characters
     - whole message under 1,000 characters (attribution lines included)
   - Push to `main` unless the user asks for a branch.

## Project facts

- Monorepo: `apps/desktop` (Electron + React), `apps/admin-web` (Angular 18), `functions` (Firebase Cloud Functions v2), `packages/shared` (types, constants), `extension` (Chrome/Edge MV3).
- **Local-only desktop app (decided 10 Dec 2026, Session T):** records stay in an encrypted store on each PC; no central database. The employee signs in with 2C Health credentials (the desktop calls 2C directly), and at Stop / Sign out gets an EOD report filled in by the system, which they can edit freely and save to a local drive; the app keeps the day's record and every saved EOD version. Settings come from a file shipped with the installer. Firebase (`desktop-activity`), the Cloud Functions and `apps/admin-web` are removed in Session L.
- Parked until central storage is approved: the self-hosted PostgreSQL + Fastify server (`docs/PLAN.md` section 3) and the admin panel parity checklist (section 2). Don't build for them unless a session asks.
- Local records are append-only; the EOD report is the only thing the employee edits, and each saved version is kept.
- Secrets (2C Health API tokens, AI keys) never go in the repo or in the desktop app.
- 2C Health is a healthcare product: treat window titles, URLs and 2C call logs as possibly containing patient data (PHI).
- Fixed product decisions: Windows only; no screenshots or screen capture, ever; key counts only, never key content; window titles and URLs are recorded (per-app exclusion in the settings file); timer starts on login; Stop = EOD form then sign out; auto-logoff ends the tracker session only (it never locks the PC).
