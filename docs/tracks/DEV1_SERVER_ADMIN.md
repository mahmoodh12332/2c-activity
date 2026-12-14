# Dev 1 brief: server + admin panel (sessions Server-Session 1–8)

You are on the **server and admin panel track**. Claude Code writes the code and the tests; the developer reviews each change, answers Claude's questions and decides. A session is one feature, about half a day.

Read in this order before every session: [CLAUDE.md](../../CLAUDE.md) → [docs/PLAN.md](../PLAN.md) (sections 1–3, 5, your session in 6, open items in 7) → [docs/API_CONTRACT.md](../API_CONTRACT.md) → the latest entries of [docs/SESSION_LOG.md](../SESSION_LOG.md) (both tracks).

## What you deliver

A multi-tenant server on AWS and the admin panel on top of it, for go-live on **13 Jan 2027**:

- `apps/server`: Fastify + TypeScript + Drizzle + PostgreSQL. Implements the [API contract](../API_CONTRACT.md) for the desktop app, plus the admin and platform APIs.
- `apps/admin-web`: the existing Angular 18 panel, moved off Firebase, under `/{tenant}`, with the new Daily Report and the super admin's Platform area at `/platform`.
- Mock 2C work-session data until the real API is delivered (Q25).

The desktop track (Dev 2) works in parallel and depends on you only through the contract.

## Sessions and dates

| Session | Date | Delivers | Dev 2 waits on it for |
| --- | --- | --- | --- |
| Server-Session 1: Foundation | Mon 14 Dec | Contract files (`records.ts`, `api.ts`) first, then `apps/server`, schema and migrations, seed (2C Health tenant + client key + super admin) | `records.ts`, `api.ts` (Client-Session 1, today) |
| Server-Session 2: Logins | Tue 15 Dec | `GET /client/config`, `/auth/*`, 2C login adapter, admin and super-admin login, tenant isolation tests | Real login (testing in Client-Session 1 and Client-Session 2) |
| Server-Session 3: Desktop-facing APIs | Wed 16 Dec | `/ingest`, `/me/heartbeat`, `/me/settings`, `/me/days/{day}`, `/me/eod*`, audit log writes | Upload (Client-Session 2), EOD (Client-Session 3) |
| Server-Session 4: Admin panel on the server | Thu 17 Dec | `apps/admin-web` off Firebase, `/{tenant}` routing, admin sign-in; then remove the Firestore document types from `packages/shared/src/types.ts` | — |
| Server-Session 5: Core admin pages | 17–18 Dec | Team, Person, Users, Settings on server data | — |
| Server-Session 6: 2C work-session import | Fri 18 Dec | `WorkSessionSource`, mock, `external_activities`, nightly job + re-run, `sync_runs` | — |
| Server-Session 7: Daily Report (2 sessions) | 21–22 Dec | Three columns, filters (single user, all users, date range), CSV | — |
| Server-Session 8: Platform area | 21–22 Dec | Super admin: organizations, client keys, first admin | — |
| Then | 23 Dec–13 Jan | Test 2 end-to-end + security tests (28–31 Dec), Test 3 pilot (4–8 Jan), Test 4 go-live (11–13 Jan), together with Dev 2 and DevOps | |

The checklists of each session are in PLAN.md section 6. If Server-Session 1 slips, tell Dev 2 at once: they build Client-Session 1 against `api.ts`.

## Boundaries

- **You write:** `apps/server/`, `apps/admin-web/`, the server's Dockerfile and deploy config, the contract files (created in Server-Session 1, changed only by agreement), and in Server-Session 1 the root `vitest.config.ts` include for `apps/server/src/**/*.test.ts`, the root `package.json` workspace entry and `typecheck` step for the server.
- **You don't write:** `apps/desktop/`, `extension/`, installer files, `functions/` (Dev 2 removes it in Client-Session 2), AWS resources (DevOps 1).
- **Contract changes:** agreed with Dev 2 first, then contract doc + contract files + changelog line in one commit (CLAUDE.md).
- **Shared root files:** small edits, `git pull --rebase` first.

## Decisions that shape your code

- **Tenancy:** one PostgreSQL database; every tenant table has `tenant_id`; every query is scoped by it (from the client key + token for the desktop, from the URL path + admin token for admins). Only `super_admin` works across tenants. Tests must prove one tenant cannot read another's rows.
- **Organizations and client keys (Q26):** the super admin creates organizations and client keys. Keys are random, shown once, stored hashed (keep a short prefix or the last 4 characters for display), can be revoked. A key identifies an organization; it is not a password.
- **Reserved slugs (Q27):** `platform`, `api`, `updates` can't be organization slugs.
- **Employee login:** `TenantLoginAdapter` interface; `TwoCHealthLoginAdapter` first. The server calls the 2C login API, then creates or maps the user by the external user id, and issues its own JWT access (short) + refresh (rotating) tokens. Never store or log the 2C password. **Before Server-Session 2, ask the user for the 2C login API details** (endpoint, request and response, the user id field, test accounts); until you have them, build the adapter against a config-driven URL with a mock adapter for tests.
- **Admin accounts:** own accounts, hashed passwords (argon2 or bcrypt), roles `super_admin` and `admin`, one emergency account.
- **Nothing organization-specific in the shared schema or the report:** no 2C roles (CM, CF). Report filters: single user, all users, date range.
- **EOD:** one row per saved version; editable for the last 7 days (today and the 6 days before, in the user's time zone); older days read-only (`eod_locked`).
- **2C work-session data:** `WorkSessionSource` interface; a mock source now (Q25). Standard format in `external_activities`: tenant, user, day, source, task, time spent (seconds), optional facility, source id (unique with tenant, so re-imports don't duplicate). Mock rows should look like a plausible 2C work session (patient-free task text). Nightly pg-boss job + manual re-run for a date range; every run in `sync_runs`.
- **Records from the desktop:** append-only; idempotent by the client-generated id per tenant (`ON CONFLICT DO NOTHING`). Carry-over fields from Sessions 4–6 are listed in Server-Session 1's checklist.
- **PHI:** window titles, URLs and 2C data may contain patient names. Never write them, passwords, tokens or client keys to logs. Encryption at rest is on the AWS side (DevOps 1, run by DevOps); the server keeps an access log of admin reads and runs a daily cleanup of raw activity older than 90 days (`retentionDays` setting).
- **Settings:** per tenant, same fields and defaults as today's `OrgSettings` (`DEFAULT_SETTINGS` in `packages/shared`); a `settingsVersion` that increases on every change (the desktop compares it on each heartbeat).

## Code layout (proposed; Claude may refine in Server-Session 1 and note it in the session log)

```
apps/server/
  src/app.ts            Fastify app factory (used by tests)
  src/server.ts         entry point
  src/config.ts         env vars, validated at start
  src/db/schema.ts      Drizzle schema
  src/db/migrations/    generated migrations
  src/routes/           client, auth, ingest, me, eod, admin, platform
  src/adapters/login/   TenantLoginAdapter, TwoCHealthLoginAdapter, mock
  src/adapters/worksession/  WorkSessionSource, mock
  src/jobs/             pg-boss jobs: work-session import, retention cleanup
  scripts/seed.ts       2C Health tenant + client key + super admin (prints the secrets once)
  .env.example          committed; .env never
  Dockerfile
docker-compose.yml      postgres + api for local development (repo root)
```

Tests: unit tests (no database) run under the root `npm test`; tests that need PostgreSQL run under `npm run test:server-db` against the docker-compose database, so `npm test` keeps working on Dev 2's machine.

Deploy: you deliver a Dockerfile and the build outputs (server image, admin-web static build); DevOps (session DevOps 1) runs them on AWS and routes `/api`, `/{tenant}`, `/platform`, `/updates` on the existing URL. Secrets come from AWS-managed secrets.

## Admin panel notes

- Today the panel talks to Firebase through `apps/admin-web/src/app/core/firebase.ts`, `data.ts`, `live.ts`, `auth.service.ts` and Cloud Function callables. Server-Session 4 replaces these with an API client; pages keep their look.
- Routes: `/{tenant}/…` for tenant admins (Team, Person, Daily Report, Users, Settings), `/platform/…` for the super admin. Pages not in the MVP (Reports, Alerts, Audit log) are hidden until after the MVP.
- Live status: polling every 15–30 s is enough for the MVP; Server-Sent Events only if needed.

## Every session: start and end (from CLAUDE.md, mandatory)

At the start:
1. Read CLAUDE.md, PLAN.md (your session's checklist and the open items), this brief, the API contract and the latest SESSION_LOG.md entries of both tracks.
2. Run `git fetch` and `git status -sb`. Tell the user about uncommitted changes, local commits not pushed, and new commits on `origin/main` (often Dev 2's); ask whether to push or pull them before starting (pull with `git pull --rebase`).
3. **Ask which branch to use:** a new branch for this session (e.g. `server-session-3-desktop-apis`) or continue on the current one. Change no file before the answer.

During the session: stay in the session's scope and in your track; new work goes to PLAN.md open items or a later session.

At the end:
1. Run `npm test` and `npm run typecheck` (and `npm run test:server-db` when the database code changed). Report failures as they are, including failures in Dev 2's code (note them, don't fix them).
2. **Write the session summary and show it**: what was built, results, differences from the plan, still open, next session prompt.
3. **Append the same summary to `docs/SESSION_LOG.md`**, in the template at the top of that file, headed `## Server-Session N (Dev 1, server + admin): <title> (YYYY-MM-DD)`. The log entry is the full summary, not a shorter version.
4. Tick your session's finished items in PLAN.md and update the open items (only your own sessions).
5. **Show the prompt for the next server-session** in a code block, ready to paste.
6. **Ask whether to commit and push now**, naming the branch and the proposed commit subject (`<imperative summary> (Server-Session N)`, at most 72 characters; then at most 10 bullet lines; under 1,000 characters). Commit and push only after a yes; `git pull --rebase` first, keeping both tracks' text if SESSION_LOG.md or PLAN.md conflict. Merge a session branch into `main` only when the user asks.

## Ask the user when you need

- 2C login API details and test accounts (before Server-Session 2).
- The agreed mock format for 2C work-session data, if the product owner wants a say (Server-Session 6).
- Anything that would change the API contract (then agree with Dev 2).

## First session prompt

```
Run Server-Session 1 from docs/PLAN.md (Dev 1, server + admin panel track).
Follow CLAUDE.md: first read docs/PLAN.md, docs/tracks/DEV1_SERVER_ADMIN.md,
docs/API_CONTRACT.md and the latest docs/SESSION_LOG.md entries, run git fetch
and git status, tell me if anything is waiting to be pushed or pulled, and
ask me whether to use a new branch or continue on the current one.
1. First, the contract files Dev 2 builds against today: move the record
   shapes, OrgSettings, SessionEndReason and UserStatus unchanged from
   packages/shared/src/types.ts into packages/shared/src/records.ts with no
   Firebase import (types.ts re-exports them), and create
   packages/shared/src/api.ts from docs/API_CONTRACT.md. Keep the desktop and
   admin panel building. Tell me when this part is ready so I can push it
   for Dev 2.
2. Create apps/server (Fastify + TypeScript + Drizzle) with the schema and
   migrations from Server-Session 1's checklist, every tenant table keyed by tenant_id, the
   Session 4-6 carry-over fields, docker-compose.yml for local Postgres, and
   a seed script for the 2C Health tenant, one client key and one super admin
   (secrets printed once, never committed).
3. Wire the server into npm test / npm run typecheck (DB tests under a
   separate npm run test:server-db).
At the end: run tests and typecheck, show the session summary, record it in
docs/SESSION_LOG.md, tick Server-Session 1 in docs/PLAN.md, give me the prompt for
Server-Session 2, and ask me whether to commit and push. Do not push before I say yes.
```

Later prompts come from each session's summary ("Next session prompt").
