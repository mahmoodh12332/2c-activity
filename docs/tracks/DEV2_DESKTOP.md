# Dev 2 brief: desktop app (sessions Client-Session 1–5, Test 1)

You are on the **desktop track**. Claude Code writes the code and the tests; the developer reviews each change, answers Claude's questions and decides. A session is one feature, about half a day.

Read in this order before every session: [CLAUDE.md](../../CLAUDE.md) → [docs/PLAN.md](../PLAN.md) (sections 1, 4, 5, your session in 6, open items in 7) → [docs/API_CONTRACT.md](../API_CONTRACT.md) → the latest entries of [docs/SESSION_LOG.md](../SESSION_LOG.md) (both tracks).

## What you deliver

The existing Windows desktop app (`apps/desktop`, Electron + React), moved from Firebase to the company's server, for go-live on **13 Jan 2027**:

- The organization is identified by its client key; settings come from the server.
- Sign-in through the server (2C Health credentials for tenant 1).
- Activity uploaded to the API from the encrypted queue.
- The EOD editor, with the day's activity beside it, and the EOD check at Stop / Sign out.
- A new installer with its own version numbers and the client key.

Everything built in Sessions 4–6 (tracking engine, timer, breaks, idle sign-out, sign-in window, watchdog) stays as it is; its 118 tests keep passing.

## Sessions and dates

| Session | Date | Delivers | Needs from Dev 1 |
| --- | --- | --- | --- |
| Client-Session 1: Server client and login | 14–15 Dec | API client, client key from the install config, `GET /client/config`, login / refresh / logout through the server, tokens in DPAPI | `records.ts`, `api.ts` (Server-Session 1, 14 Dec); real login from Server-Session 2 (15 Dec), mock until then |
| Client-Session 2: Upload, Firebase removed | Wed 16 Dec | Queue → `/ingest`, heartbeat, settings refresh; Firebase removed from the desktop; `functions/`, `tests/rules/`, `firebase.json`, `firestore.rules`, `firestore.indexes.json` removed | `/ingest`, `/me/heartbeat` (Server-Session 3, 16 Dec), mock until then |
| Client-Session 3: EOD (2 sessions) | 17–18 Dec | EOD editor with the day's activity, the 7-day window, versions, check at Stop / Sign out | `/me/eod*`, `/me/days/{day}` (Server-Session 3) |
| Client-Session 4: Installer and updates | Mon 21 Dec | Version numbers per build, client key at install (Q28), update channel at `/updates`, code signing when the certificate arrives | `/updates` hosting (DevOps 1) |
| Client-Session 5: Fixes from review | Tue 22 Dec | | |
| Test 1: Hardware tests | 23–24 Dec | Session 4–6 checklists + the new login, upload and EOD flows on real PCs | Test environment (DevOps 1) |
| Then | 28 Dec–13 Jan | Test 2 end-to-end + security tests, Test 3 pilot (4–8 Jan), Test 4 go-live (11–13 Jan), with Dev 1 and DevOps | |

The checklists of each session are in PLAN.md section 6.

## Boundaries

- **You write:** `apps/desktop/`, `extension/`, installer config, the desktop-only shapes in `packages/shared/src/types.ts` (IPC: `LiveStatus`, `TimerSnapshot`, `IdleWarning`, `QueueItem`…), and in Client-Session 2 the removal of `functions/`, `tests/rules/`, the Firebase rules/hosting files, the `functions` include in `vitest.config.ts` and the `functions` build and Firebase scripts in the root `package.json`.
- **You don't write:** `apps/server/`, `apps/admin-web/` (it still uses Firebase until Server-Session 4 on 17 Dec, so don't remove the Firestore document types from `types.ts`: Dev 1 does that after Server-Session 4), AWS resources.
- **Contract files** (`packages/shared/src/api.ts`, `records.ts`): you call them; changes are agreed with Dev 1 first (CLAUDE.md).
- **Until the server exists:** use a small local mock API that follows the contract (e.g. `apps/desktop/scripts/mock-api.mjs`, dev only, not shipped). Point the app at the test server as soon as DevOps 1 and Server-Session 2 give one.

## Decisions that shape your code

- **Client key (Q26, Q28):** read from `C:\ProgramData\Activity Monitor Pro\client.json` (written by the installer; IT can pass it as an installer option). If it's missing, ask for it once on first start and save it. Send it as `X-Client-Key` on every request. Unknown or revoked key → a clear "this computer is not set up for an organization" screen, no tracking.
- **Base URL:** from `client.json`, with a built-in default for the production URL.
- **Login:** the Session 6 sign-in window, consent and Session 5 sign-out flow stay. The password goes to our server only (never stored, never logged). Access + refresh tokens stored with `safeStorage` (DPAPI). Map the API errors (`invalid_credentials`, `user_disabled`, `upstream_unavailable`, `rate_limited`) to plain messages.
- **Upload:** the existing encrypted queue (`apps/desktop/src/main/queue.ts`) stays the offline store; it sends batches of up to 500 to `POST /ingest` every `syncIntervalSec` and before every sign-out. Accepted and duplicate ids leave the queue; rejected ones are logged and dropped. The old `QueueItem.uid` stays local (records of a signed-out user wait for that user, as today).
- **Heartbeat:** every 60 s and on state changes; when `settingsVersion` goes up, fetch `GET /me/settings`.
- **EOD:** fields are tasks (title, minutes, notes), roadblocks, plan for tomorrow, notes. Beside the editor: `GET /me/days/{day}` plus the records still in the local queue. Editable for the last 7 days (today and the 6 days before); older days read-only. Every save is a new version on the server; on `version_conflict` show the newer version and let the employee merge.
- **Sign-out:** Stop / Sign out checks `GET /me/eod/{today}`; if it's missing, open the editor first (the employee may still go back and sign out once it's saved). Automatic sign-outs (idle, lock, sleep, OS sign-out) never wait for the EOD. No sign-out reason. Pause keeps its reasons.
- **Offline:** tracking and the queue keep working offline. The EOD check at sign-out needs the server: if it can't be reached, say so and let the employee sign out (the EOD can be written within 7 days).
- **Remote end-session and removed-computer handling** (Session 5, Firebase) are removed for now; they come back after the MVP.
- **Consent:** `CONSENT_VERSION` (now 4) is bumped in Test 2 for the final text, which must say that activity is sent to the company's server.
- **PHI:** titles and URLs may contain patient names; never write them, passwords, tokens or the client key to the app log.

## Where things are today

| What | Where |
| --- | --- |
| Firebase sync (to be replaced) | `apps/desktop/src/renderer/src/sync.ts` |
| Firebase sign-in (to be replaced) | `apps/desktop/src/renderer/src/auth.tsx`, `pages/Login.tsx` |
| Encrypted queue | `apps/desktop/src/main/queue.ts` |
| Session start/stop, sign-out flow | `apps/desktop/src/main/sessionManager.ts`, `dayTimer.ts`, `idleEngine.ts` |
| Sign-in window on top, watchdog | `apps/desktop/src/main/loginGuard.ts`, `watchdog.ts`, `runState.ts` |
| Timer window | `apps/desktop/src/renderer/src/pages/Timer.tsx` |
| Internet probe (point at the server health URL in Client-Session 2) | `apps/desktop/src/main/trackers/internetProbe.ts` |
| Auto-update | `apps/desktop/src/main/updater.ts` |
| Defaults, consent text | `packages/shared/src/constants.ts` (`DEFAULT_SETTINGS`, `CONSENT_TEXT`, `CONSENT_VERSION`) |
| Feature list for the product owner | `docs/DESKTOP_FEATURES.md` (short bullets; update when a session adds or changes a feature) |
| Manual test cases (master, Excel) | `docs/manual-tests/QA_DEV2_DESKTOP.xlsx` (the `session-4…`, `session-5…`, `session-6…` Markdown checklists were imported into it and keep the Session T results); Dev 1's cases are in `QA_DEV1_SERVER_ADMIN.xlsx` |

Also in Client-Session 2: remove the unused `recharts` dependency from the desktop.

## Every session: start and end (from CLAUDE.md, mandatory)

At the start:
1. Read CLAUDE.md, PLAN.md (your session's checklist and the open items), this brief, the API contract and the latest SESSION_LOG.md entries of both tracks.
2. Run `git fetch` and `git status -sb`. Tell the user about uncommitted changes, local commits not pushed, and new commits on `origin/main` (often Dev 1's); ask whether to push or pull them before starting (pull with `git pull --rebase`).
3. **Ask which branch to use:** a new branch for this session (e.g. `client-session-2-upload`) or continue on the current one. Change no file before the answer.

During the session: stay in the session's scope and in your track; new work goes to PLAN.md open items or a later session.

At the end:
1. Run `npm test` and `npm run typecheck`. Report failures as they are, including failures in Dev 1's code (note them, don't fix them).
   Then create or update the session's manual test cases in `docs/manual-tests/QA_DEV2_DESKTOP.xlsx` ("Desktop" sheet, and "Integration" for checks against the real server), as CLAUDE.md requires.
2. **Write the session summary and show it**: what was built, results, differences from the plan, still open, next session prompt.
3. **Append the same summary to `docs/SESSION_LOG.md`**, in the template at the top of that file, headed `## Client-Session N (Dev 2, desktop): <title> (YYYY-MM-DD)`. The log entry is the full summary, not a shorter version.
4. Tick your session's finished items in PLAN.md and update the open items (only your own sessions).
5. **Show the prompt for the next client-session** (or Test 1) in a code block, ready to paste.
6. **Ask whether to commit and push now**, naming the branch and the proposed commit subject (`<imperative summary> (Client-Session N)`, at most 72 characters; then at most 10 bullet lines; under 1,000 characters). Commit and push only after a yes; `git pull --rebase` first, keeping both tracks' text if SESSION_LOG.md or PLAN.md conflict. Merge a session branch into `main` only when the user asks.

## First session prompt

```
Run Client-Session 1 from docs/PLAN.md (Dev 2, desktop track).
Follow CLAUDE.md: first read docs/PLAN.md, docs/tracks/DEV2_DESKTOP.md,
docs/API_CONTRACT.md and the latest docs/SESSION_LOG.md entries, run git fetch
and git status, tell me if anything is waiting to be pushed or pulled, and
ask me whether to use a new branch or continue on the current one.
If Dev 1 has not pushed packages/shared/src/api.ts and records.ts yet, tell me
and build against docs/API_CONTRACT.md with a local mock API (dev only).
1. API client in the desktop main process: base URL and client key from
   C:\ProgramData\Activity Monitor Pro\client.json (ask once on first start if
   missing), X-Client-Key and X-App-Version on every request, token refresh.
2. GET /client/config on start: organization and settings from the server;
   unknown or revoked key -> "this computer is not set up" screen.
3. Sign-in through POST /auth/login, keeping the Session 6 sign-in window,
   consent and the Session 5 sign-out flow; tokens stored with safeStorage;
   logout with the session end reason.
Keep the Session 4-6 behaviour and their tests passing. Upload is Client-Session 2, EOD is Client-Session 3.
At the end: run tests and typecheck, show the session summary, record it in
docs/SESSION_LOG.md, tick Client-Session 1 in docs/PLAN.md, give me the prompt for
Client-Session 2, and ask me whether to commit and push. Do not push before I say yes.
```

Later prompts come from each session's summary ("Next session prompt").
