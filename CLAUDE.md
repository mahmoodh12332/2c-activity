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
- Target backend (decided 10 Dec 2026): self-hosted **PostgreSQL + Node.js/Fastify API** in `apps/server` (Drizzle migrations, pg-boss jobs, SSE live updates, JWT auth, Caddy, Docker Compose). Firebase (`desktop-activity`) is the v0.2.0 prototype backend and is removed in Session 3.
- Log tables are append-only from clients; ingestion is idempotent (client-generated ids).
- The existing admin panel features must keep working unchanged (parity checklist in `docs/PLAN.md` section 2).
- Secrets (2C Health API tokens, JWT keys, AI keys) go in the server's environment file, never in the repo.
- 2C Health is a healthcare product: treat window titles, URLs and 2C call logs as possibly containing patient data (PHI).
- Fixed product decisions: Windows only; no screenshots or screen capture, ever; key counts only, never key content; window titles and URLs are recorded (admin per-app exclusion); timer starts on login; Stop = EOD form then sign out; auto-logoff ends the tracker session only (it never locks the PC).
