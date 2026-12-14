# API contract: desktop ⇄ server (v1)

Draft 1, 14 Dec 2026. The server (Dev 1) implements this; the desktop app (Dev 2) calls it. Neither side changes it alone:

1. Propose the change to the other developer (message, or a PR touching only this file).
2. When both agree, update this file and the contract files (`packages/shared/src/api.ts`, `packages/shared/src/records.ts`) in the same commit, and add a line to the changelog at the end.
3. A change that breaks the other side lands only together with that side's fix, or behind a new field that is optional for a while.

Admin-panel endpoints are not part of this contract; they belong to Dev 1 alone (listed at the end for orientation).

## Conventions

- Base URL: `https://{existing url}/api/v1`. Test environment: whatever DevOps 1 gives (temporary AWS address until the URL is ready). The desktop reads the base URL from its install config (`client.json`, see Q28 in `docs/PLAN.md`) with a built-in default.
- JSON in and out, UTF-8. Times are **milliseconds since epoch** (numbers), the same as today's desktop records. A `day` is `YYYY-MM-DD` in the employee's computer time zone, as the desktop records it.
- Every desktop request carries `X-Client-Key: <client key>`. After login it also carries `Authorization: Bearer <access token>`. The server rejects a token whose tenant does not match the key's tenant.
- `X-App-Version: <desktop version>` on every request (for logs and support).
- Errors: HTTP status + `{ "error": { "code": "<snake_case>", "message": "<for logs, not shown raw to users>" } }`.
- Common error codes: `invalid_client_key` (401), `client_key_revoked` (401), `token_expired` (401, desktop refreshes once then retries), `unauthorized` (401), `forbidden` (403), `not_found` (404), `validation_failed` (400, with `details`), `rate_limited` (429, `Retry-After` header), `server_error` (500).
- Record ids are created on the desktop (UUID), so retries are safe: the server ignores an id it already has for that tenant.

## Types

TypeScript names refer to `packages/shared/src/records.ts` (the records the desktop already produces, `OrgSettings`, `SessionEndReason`, `UserStatus`; moved there unchanged from `types.ts` in Server-Session 1, without any Firebase import) and `packages/shared/src/api.ts` (request/response shapes of this contract; created in Server-Session 1). `OrgSettings` is sent without `updatedAt` / `updatedBy`.

## 1. Organization from the client key

### `GET /client/config`
Before login. Identifies the organization.

Response 200:
```json
{
  "tenant": { "id": "t_2chealth", "slug": "2chealth", "name": "2C Health" },
  "login": { "method": "password", "usernameLabel": "2C Health username" },
  "settings": { "...": "OrgSettings" },
  "settingsVersion": 7,
  "consentVersion": 5,
  "serverTime": 1797200000000
}
```
Errors: `invalid_client_key`, `client_key_revoked`.

## 2. Employee sign-in

### `POST /auth/login`
```json
{ "username": "jdoe", "password": "…", "deviceId": "…", "deviceName": "PC-123", "appVersion": "0.3.0", "timeZone": "Asia/Karachi" }
```
The server verifies the credentials with the tenant's login adapter (2C login API for 2C Health), then creates or maps the user. The password is never stored or logged.

Response 200:
```json
{
  "accessToken": "…", "accessExpiresAt": 1797200900000,
  "refreshToken": "…", "refreshExpiresAt": 1799800000000,
  "user": { "id": "u_…", "externalId": "2C user id", "displayName": "Jane Doe", "email": "jane@…", "consentVersionAccepted": 4 }
}
```
Errors: `invalid_credentials` (401), `user_disabled` (403), `upstream_unavailable` (502: 2C login API not reachable), `rate_limited` (429), plus the client-key errors.

### `POST /auth/refresh`
`{ "refreshToken": "…" }` → same shape as login (new pair; the old refresh token stops working). Errors: `unauthorized`.

### `POST /auth/logout`
`{ "refreshToken": "…", "reason": "signed_out" }` (`reason` = `SessionEndReason`). → 204. The desktop still sends the matching `app_events` record through `/ingest`.

### `POST /me/consent`
`{ "version": 5, "acceptedAt": 1797200000000 }` → 204.

## 3. Activity upload

### `POST /ingest`
Up to 500 items per call; the desktop sends every `syncIntervalSec` (default 60 s) and before every sign-out.
```json
{
  "deviceId": "…",
  "items": [
    { "id": "uuid", "collection": "activities", "data": { "...": "ActivityRecord" } },
    { "id": "uuid", "collection": "app_events", "data": { "...": "AppEventRecord" } }
  ]
}
```
`collection` is a `LogCollection`: `activities` | `application_logs` | `browser_logs` | `calls` | `app_events`; `data` is the matching record type. The user comes from the token (the old `QueueItem.uid` is not sent).

Response 200:
```json
{ "accepted": ["uuid"], "duplicate": ["uuid"], "rejected": [{ "id": "uuid", "code": "validation_failed", "message": "…" }] }
```
The desktop removes accepted and duplicate items from its queue; rejected items are logged and dropped (they would fail forever). A non-200 response means "retry later", nothing was stored.

### `POST /me/heartbeat`
Every 60 s while signed in, and on every state change.
```json
{
  "deviceId": "…", "deviceName": "PC-123", "appVersion": "0.3.0", "timeZone": "Asia/Karachi",
  "status": "active", "currentActivity": "Chrome - emr.2chealth.com", "pauseReason": null,
  "sessionStartedAt": 1797190000000
}
```
`status` = `UserStatus`. Response 200: `{ "settingsVersion": 7, "serverTime": 1797200000000 }`. When `settingsVersion` is higher than the desktop's, it calls `GET /me/settings`.

### `GET /me/settings`
→ `{ "settings": { "...": "OrgSettings" }, "settingsVersion": 7 }`

## 4. The employee's own day (reference for the EOD)

### `GET /me/days/{day}`
Built from what the server has received for this user and day. The desktop adds records still waiting in its queue.
```json
{
  "day": "2026-12-14",
  "totals": { "app": 12000, "browser": 9000, "call": 1800, "idle": 600, "pause": 1800 },
  "firstStartedAt": 1797170000000, "lastEndedAt": 1797200000000,
  "apps": [{ "name": "Excel", "sec": 5400, "titles": [{ "title": "Roster.xlsx", "sec": 3000 }] }],
  "sites": [{ "domain": "emr.2chealth.com", "sec": 7200, "pages": [{ "url": "…", "title": "…", "sec": 1200 }] }],
  "calls": [{ "provider": "other", "app": "Microsoft Teams", "startedAt": 1797180000000, "endedAt": 1797181800000, "durationSec": 1800 }],
  "timeline": [{ "type": "app", "label": "Excel", "startedAt": 1797170000000, "endedAt": 1797171800000 }]
}
```
`apps` and `sites` sorted by time, longest first (max 50 each; titles/pages max 15 each).

## 5. EOD report

Content (`EodContent`):
```json
{
  "tasks": [{ "title": "Called 12 patients for follow-up", "minutes": 120, "notes": "" }],
  "roadblocks": "",
  "tomorrowPlan": "",
  "notes": ""
}
```

### `GET /me/eod?from={day}&to={day}`
List for a range (max 31 days): `{ "days": [{ "day": "2026-12-14", "status": "saved", "version": 3, "savedAt": 1797200000000, "editable": true }, { "day": "2026-12-13", "status": "missing", "editable": true }] }`.

### `GET /me/eod/{day}`
→ `{ "day": "2026-12-14", "version": 3, "savedAt": 1797200000000, "editable": true, "content": { "...": "EodContent" } }`. Error `not_found` when no EOD exists for that day.

### `PUT /me/eod/{day}`
`{ "baseVersion": 3, "content": { "...": "EodContent" } }` (`baseVersion` 0 for a new EOD) → the saved EOD (new version; every version is kept). Errors: `eod_locked` (403: the day is outside the 7-day window or in the future), `version_conflict` (409: saved meanwhile from another computer; body carries the latest EOD), `validation_failed`.

Edit window: the employee can create or edit the EOD of the last 7 days: today and the 6 days before it, judged in the user's time zone. Older days are read-only. "Today's EOD is done" = `GET /me/eod/{today}` returns 200.

## 6. Installer updates

`GET /updates/latest.yml` and the installer files, in the format electron-updater's generic provider expects. Hosted by DevOps 1; not served by the API code.

## Admin-panel endpoints (Dev 1 only, for orientation)

- `POST /admin/auth/login`, `/admin/auth/refresh`, `/admin/auth/logout`: admin and super-admin accounts.
- `/admin/{tenantSlug}/…`: team, people, person day, daily report, users, settings (tenant admins).
- `/platform/…`: organizations, client keys, first admin (super admin only).

## Changelog

| Date | Change | Agreed by |
| --- | --- | --- |
| 14 Dec 2026 | Draft 1 | Plan (both tracks) |
