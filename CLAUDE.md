# Working rules for this repo

The roadmap lives in [docs/PLAN.md](docs/PLAN.md). Finished sessions are recorded in [docs/SESSION_LOG.md](docs/SESSION_LOG.md). The desktop ⇄ server API is fixed in [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

## Two developers, two tracks

The MVP is built by Claude Code with two developers working at the same time, each in their own environment. The developer reviews the changes, answers Claude's questions and decides; Claude writes the code and the tests.

| Track | Developer | Sessions | Owns (writes) | Brief |
| --- | --- | --- | --- | --- |
| Server + admin panel | Dev 1 | Server-Session 1–8 | `apps/server/`, `apps/admin-web/`, server Dockerfile and deploy config; creates `packages/shared/src/api.ts` and `records.ts` in Server-Session 1; removes the Firestore document types from `packages/shared/src/types.ts` after Server-Session 4 | [docs/tracks/DEV1_SERVER_ADMIN.md](docs/tracks/DEV1_SERVER_ADMIN.md) |
| Desktop | Dev 2 | Client-Session 1–5, Test 1 | `apps/desktop/`, `extension/`, installer, the desktop-only shapes in `packages/shared/src/types.ts`, removal of `functions/`, `tests/rules/` and the Firebase rules/hosting files | [docs/tracks/DEV2_DESKTOP.md](docs/tracks/DEV2_DESKTOP.md) |
| AWS + URL | DevOps | DevOps 1 | AWS resources, DNS, HTTPS, deploy pipeline | section 6 of PLAN.md |

`packages/shared/src/api.ts` (requests and responses) and `packages/shared/src/records.ts` (the records the desktop uploads, settings) are **contract files**: they change only as described below.

- **Session names.** Each track numbers its sessions 1, 2, 3… in the order they run: **Server-Session 1–8** (Dev 1), **Client-Session 1–5** (Dev 2), **DevOps 1**, then **Test 1–4** (testing, pilot, go-live; Test 1 is Dev 2's, Tests 2–4 are shared). Always write the full name ("Server-Session 3", "Client-Session 2"), never a letter alone. Sessions finished before the MVP keep their old names (Session 0, 4, 5, 6, T).
- **Which track am I on?** The session prompt names the session: Server-Session … = Dev 1, Client-Session … or Test 1 = Dev 2. Read that track's brief before anything else. If the prompt names no session, ask.
- **Stay in your track.** Don't edit files another track owns. If your work needs a change there, write it down for the other developer (PLAN.md open items, or a note in your session summary) instead of making it.
- **The API contract is the only meeting point.** Build against [docs/API_CONTRACT.md](docs/API_CONTRACT.md). A change to it is agreed by both developers first, then made in the contract and the contract files in the same commit, with a changelog line. Never change it silently, and never "fix" the other side to match your guess.
- **Manual QA test cases: one Excel workbook per track** (rule added 14 Dec 2026): Dev 1 → [docs/manual-tests/QA_DEV1_SERVER_ADMIN.xlsx](docs/manual-tests/QA_DEV1_SERVER_ADMIN.xlsx), Dev 2 → [docs/manual-tests/QA_DEV2_DESKTOP.xlsx](docs/manual-tests/QA_DEV2_DESKTOP.xlsx) (its "Integration" sheet holds the desktop ⇄ server checks). Every session creates or updates its manual test cases in its own track's workbook before it is pushed: new rows for what it built, changed rows for what it changed ("Applies now?" + a note); rows QA has results for are never deleted. Never edit the other track's workbook. Each file's "How to use" sheet explains the columns.
- **`npm test` stays runnable on both developers' machines:** tests that need PostgreSQL or Docker run under a separate script (`npm run test:server-db`), not under `npm test`.
- **Shared files** (`package.json` and `vitest.config.ts` at the root, `packages/shared/src/index.ts`, `docs/PLAN.md`, `docs/SESSION_LOG.md`, this file): keep edits small and pull before editing. In PLAN.md tick only your own sessions' items.
- Until the server exists, the desktop works against a local mock that follows the contract; until the real 2C work-session API exists, the server uses mock data (Q25).

## Session workflow (mandatory)

1. **Start of every session**
   - Read `docs/PLAN.md` (your session and its items, the open items), your track brief, `docs/API_CONTRACT.md`, and the latest entries in `docs/SESSION_LOG.md`.
   - Run `git fetch` and `git status -sb`. If there are uncommitted changes, or local commits not on `origin`, tell the user what is waiting and ask whether to push it before starting. If `origin/main` has new commits (often the other track's), ask before pulling them in; pull with `git pull --rebase`.
   - **Ask which branch to work on:** a new branch for this session (proposed name: `server-session-3-desktop-apis`, `client-session-2-upload`: the session name and topic in lower case), or continue on the current branch. Wait for the answer before changing any file, and say which branch the session runs on.
2. **During the session:** stay inside the session's scope and your track. If new work comes up, add it to `docs/PLAN.md` under "Open items" or a later session; don't do it now.
3. **End of every session**
   - Run `npm test` and `npm run typecheck`. Report failures as they are, including failures in the other track's code (don't fix those; note them).
   - Create or update the session's manual test cases in your track's QA workbook (`docs/manual-tests/QA_DEV1_SERVER_ADMIN.xlsx` or `QA_DEV2_DESKTOP.xlsx`) and say in the summary how many were added or changed.
   - Write the session summary, show it to the user, and append it to `docs/SESSION_LOG.md` (use the template there; the heading names the session and the track, e.g. `## Client-Session 1 (Dev 2, desktop): Server client and login (2026-12-14)`). The log entry is the full summary as shown to the user (what was built, results, differences from the plan, still open, next session prompt), not a shorter version.
   - Tick finished items of your session in `docs/PLAN.md` and update the open items.
   - Show the user the ready-to-paste prompt for the track's next session, in a code block.
   - **Ask whether to commit and push now**, naming the branch it would go to and the proposed commit subject. Do nothing until the user answers.
4. **Git push happens only when the user says yes.** Never commit or push on your own.
   - Before pushing: show the session summary and make sure it is recorded in `docs/SESSION_LOG.md`, and that the session's test cases are in the track's QA workbook. Run `git pull --rebase` first; if `docs/SESSION_LOG.md` or `docs/PLAN.md` conflict, keep both tracks' text.
   - Write the commit message as a rephrasing of the session summary:
     - subject line of 72 characters or less, imperative mood, ending with the session name, e.g. `Add EOD editor and sign-out check (Client-Session 3)`
     - blank line, then at most 10 bullet lines wrapped at 72 characters
     - whole message under 1,000 characters (attribution lines included)
   - Push to the branch chosen at the start of the session. A session branch is merged into `main` only when the user asks (directly or through a pull request); never merge it on your own.

## Project facts

- **MVP (decided 13–14 Dec 2026):** client-server and multi-tenant, on AWS (BAA in place). Windows desktop app → server API on the existing URL (`/api`) → PostgreSQL; admin panel at `https://{existing url}/{tenant}`; super admin's Platform area at `/platform`. 2C Health is tenant 1. Go-live target 13 Jan 2027. Details: [docs/PLAN.md](docs/PLAN.md).
- Monorepo: `apps/desktop` (Electron + React), `apps/admin-web` (Angular 18), `apps/server` (Fastify + TypeScript + Drizzle, from Server-Session 1), `packages/shared` (types, constants, API types), `extension` (Chrome/Edge MV3). `functions/` and the Firebase rules/hosting files are removed in Client-Session 2; the admin panel leaves Firebase in Server-Session 4.
- **Organizations:** a super admin creates organizations and a client key for each. The desktop sends its client key on every request to identify its organization and load its configuration; the key is stored hashed on the server and is not a password.
- **Login:** employees sign in with their organization's credentials (2C Health login for tenant 1); the server verifies them through the tenant's login adapter, then creates or maps the user and issues its own tokens. Admins and the super admin have their own accounts on the server.
- **Report:** one row per user per day: desktop activity · EOD report · 2C work-session data (standard format: task, time spent, optional facility). Filters: single user, all users, date range. Nothing organization-specific (such as 2C's CM/CF roles) is recorded, reported or filtered.
- **EOD:** written by the employee in the desktop app with the day's activity beside it; stored on the server, every version kept; editable for the last 7 days. Stop / Sign out checks that today's EOD is done; no sign-out reason. Pause keeps its reasons.
- Records are append-only and idempotent by client-generated id; the EOD is the only thing the employee edits.
- Secrets (2C Health API tokens, JWT keys, AI keys, client keys, seed passwords) never go in the repo or in the desktop app; on AWS they live in managed secrets.
- 2C Health is a healthcare product: treat window titles, URLs and 2C data as possibly containing patient data (PHI). Encrypted at rest, access logged, raw activity kept 90 days.
- Fixed product decisions: Windows only; no screenshots or screen capture, ever; key counts only, never key content; window titles and full URLs are recorded (per-app exclusion and domain-only mode are settings); timer starts on login; auto-logoff ends the tracker session only (it never locks the PC).
