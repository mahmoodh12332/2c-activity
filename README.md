# Activity Monitor Pro

A Windows desktop tracker, a web admin panel, and a Firebase backend (project `desktop-activity`).

| Part | Folder | What it does |
| --- | --- | --- |
| Desktop app | `apps/desktop` | Electron + React. Tracks the active app, browser tabs (through the extension), Zoom/RingCentral calls, idle and pause time. Shows the employee a work timer with Pause / Resume and Stop / Sign out, and signs them out automatically after inactivity, lock or sleep. Lives in the system tray. |
| Web admin panel | `apps/admin-web` | Angular 18 on Firebase Hosting (or one double-click HTML file). Team status, per-person timelines, reports with CSV export, user management, company settings. Admins only. |
| Browser extension | `extension` | Chrome/Edge (Manifest V3). Sends the active tab's address and RingCentral web call state to the desktop app on `127.0.0.1:47615`. |
| Cloud Functions | `functions` | User management (create, set role, disable), exactly-once daily summaries, work-hours alerts, audit log, 90-day cleanup, presence check. |
| Security | `firestore.rules` | Employees write and read only their own logs; logs are append-only; admins read everything; alerts and audit log are admin-only. |
| Tests | `*.test.ts`, `tests/rules` | Unit tests (`npm test`) and security-rules tests (`npm run test:rules`, needs the Firestore emulator). |
| Shared code | `packages/shared` | Types, constants, Firebase setup, formatting helpers. |

## How it fits together

```
Browser extension ──► Desktop app (main process)
                        window tracker · call detector · idle engine
                                   │
                            session manager ──► encrypted local queue
                                                        │
                         renderer (React) ── batched writes ──► Firestore ◄── Web admin panel
                                                                    │
                                                         Cloud Functions (summaries, cleanup)
```

- Tracking runs in the Electron main process. Each finished session becomes a detail record (`application_logs`, `browser_logs` or `calls`) plus an `activities` record.
- Records go to a local queue first (encrypted with Windows DPAPI), so nothing is lost offline. The renderer writes them to Firestore in batches every 60 seconds.
- Long sessions are cut every 10 minutes and at midnight, so dashboards stay close to live.
- `daily_summaries` are kept up to date by Cloud Functions and power the reports and 7/30-day charts. Each record is counted exactly once (a marker in `summary_marks` turns a retried trigger into a no-op).
- Every 5 minutes a presence check marks silent apps offline and, during work hours, raises **alerts** when someone's app goes offline or isn't started 30 minutes after work begins.
- Admin actions (users created, roles changed, accounts disabled, settings changed) go to the **audit log**, kept 365 days.
- Every record carries the employee's time zone; the admin panel shows times in the employee's zone or the admin's, by choice.

## One-time setup

You need **Node.js 20+**, the **Firebase CLI** (`npm i -g firebase-tools`) and, for building the installer, a Windows PC.

1. **Install dependencies** (repo root, admin panel, functions):
   ```
   npm install
   npm --prefix apps/admin-web install
   npm --prefix functions install
   ```
2. **Firebase config.** The desktop app reads the repo-root `.env`. The Angular admin panel reads `apps/admin-web/src/environments/environment.ts`. Both already hold your `desktop-activity` config.
3. **Firebase console:**
   - Authentication → Sign-in method → enable **Email/Password**.
   - Firestore → create the database (production mode).
   - Upgrade to the **Blaze** plan (Cloud Functions require it).
   - Google Cloud console → APIs & Services → Credentials → restrict the browser API key to your Hosting domain and the Firebase APIs.
4. **Deploy the backend:**
   ```
   firebase login
   npm run deploy:rules
   npm run deploy:functions
   ```
   Indexes take a few minutes to build. Queries show an "index" error until they finish.
5. **Create the first admin:**
   - Firebase console → Authentication → Add user (your email and a password).
   - Project settings → Service accounts → Generate new private key. Save it **outside** this folder.
   - In PowerShell:
     ```
     cd functions
     $env:GOOGLE_APPLICATION_CREDENTIALS="C:\keys\desktop-activity.json"
     npm run grant-admin -- you@company.com
     ```
6. **Deploy the admin panel:**
   ```
   npm run deploy:admin
   ```
   It is served at `https://desktop-activity.web.app`. Sign in with the admin account and add employees on the **Users** page.

   Run it locally with `npm run dev:admin` (http://localhost:4800). No hosting yet? Run `npm --prefix apps/admin-web run build:file`. This makes `apps/admin-web/dist-file/Admin Panel.html`, a single self-contained file that opens in your browser by double-click.

## Desktop app

Development (Windows):
```
npm run dev:desktop
```

Build the installer (Windows):
```
npm run dist:desktop
```
The installer is written to `apps/desktop/release/ActivityMonitorPro-Setup-<version>.exe`.

From Linux or macOS (no Wine needed): `npm run dist:linux-to-win -w apps/desktop`. It packages the app, sets the exe icon in pure JavaScript, and compiles `apps/desktop/installer/installer.nsi` with the native NSIS compiler. That installer is per-user: no admin rights needed. It installs to `%LOCALAPPDATA%\Programs\Activity Monitor Pro`, with Start menu and desktop shortcuts, and an uninstaller listed in Windows "Apps".

- **Code signing:** set `CSC_LINK` (path to your .pfx) and `CSC_KEY_PASSWORD` before `dist`. Unsigned builds work but SmartScreen and antivirus tools may warn or block.
- **Auto-update:** installed apps check `https://desktop-activity.web.app/updates` 30 seconds after start and then every 4 hours. They download new versions in the background and install silently on the next restart, or straight away from "Restart to update". To release a version:
  1. Bump `version` in `apps/desktop/package.json`.
  2. Build the installer. This also writes `release/latest.yml`.
  3. Run `npm run deploy:admin`. It copies the installer and `latest.yml` into Firebase Hosting `/updates` with the admin panel.
- **Start with Windows:** on by policy (admin Settings → "Start with Windows (required)"). The app starts hidden in the tray.
- **Logs:** `%APPDATA%\Activity Monitor Pro\logs\main.log` (rotated at 2 MB). Employees can open the folder from Settings → "Open log folder".

What employees see: sign-in → consent screen (must accept before anything is tracked) → a small timer window: time worked today, Pause (with a break reason) / Resume, Stop / Sign out, and their own sessions today. Pause/resume is also in the tray menu. Closing the window keeps tracking in the tray. After the admin's idle time without input, a "Still here?" warning shows on every monitor; if nobody answers, the employee is signed out and the idle time is not counted. Locking the PC, sleep or signing out of Windows signs them out at once.

**Quit** from the tray asks for confirmation, records an "app closed" event, uploads what's queued, and marks the user offline with the reason. Admins can hide Quit entirely (Settings → "Allow Quit"). Ending the app in Task Manager can't be prevented, but heartbeats stop, so a "went offline" alert follows within the alert window.

## Browser extension

For testing: Chrome → `chrome://extensions` (Edge → `edge://extensions`) → Developer mode → **Load unpacked** → choose the `extension` folder.

For rollout: publish it to the Chrome Web Store / Edge Add-ons as unlisted, or force-install it on company PCs with Group Policy (`ExtensionInstallForcelist`). Once you know the published extension ID, add it in admin Settings → "Allowed browser extension IDs" so the desktop app only accepts that extension.

Without the extension, browser time is still recorded, but as app time with the window title instead of the address.

## Company settings (admin panel → Settings)

You can set:
- **Tracking:** idle threshold (default 5 min), what is tracked (incl. activity level on/off), and full URL vs domain only (default full URL).
- **Automatic sign-out and breaks:** warning length (default 60 s), how long a call postpones sign-out (default 120 min), break reasons.
- **Alerts:** work hours, workdays and time zone (default 09:00–18:00 Mon–Fri, Asia/Karachi), and how long someone can be offline before an alert (default 20 min).
- **Desktop app policy:** require start with Windows, and allow Quit.
- **Security:** the browser extension allowlist.
- **Other:** excluded apps and websites, sync interval, retention (default 90 days), and the call-detection patterns.

Desktop apps pick up changes within seconds. Every change is recorded in the audit log under the admin who made it.

Call detection:
- **Zoom desktop:** a `Zoom.exe` window whose title matches the meeting pattern (e.g. "Zoom Meeting").
- **RingCentral desktop:** a `RingCentral.exe` window whose title matches the call pattern.
- **RingCentral in the browser:** the extension reports a call while a RingCentral tab is playing audio, or a RingCentral Video meeting room is open.

If a new Zoom/RingCentral version renames its windows, update the patterns in Settings. No new release is needed.

## Data model

| Collection | Written by | Notes |
| --- | --- | --- |
| `users/{uid}` | Functions, the user (status/consent only) | role, status, lastSeenAt, currentActivity, consent |
| `activities` | Desktop app | one row per session: app, browser, call, idle, pause |
| `application_logs` | Desktop app | app name, exe path, window title |
| `browser_logs` | Desktop app | browser, full URL (or domain), page title |
| `calls` | Desktop app | provider, detectedBy (window / extension) |
| `app_events` | Desktop app | app started / closed, signed in / out, paused / resumed, automatic and admin sign-outs (with the computer), internet outages |
| `daily_summaries/{uid}_{day}` | Functions | totals per type, seconds per app and per domain |
| `summary_marks` | Functions | exactly-once markers for summary updates |
| `alerts` | Functions (admins resolve) | went offline / not started, during work hours |
| `audit_logs` | Functions | admin actions and settings changes (365 days) |
| `settings/main` | Admins | company settings (`updatedBy` = the admin, for the audit log) |

All log rows carry `userId`, `orgId` (`main` for the single-company MVP) and `day` (`YYYY-MM-DD`, local time).

## Local testing with emulators

```
npm run emulators
```
Then set `VITE_USE_EMULATORS=true` in `.env` (desktop) and `useEmulators: true` in `apps/admin-web/src/environments/environment.ts` (admin panel).

## Tests

```
npm test            # unit tests: session manager, shared helpers, work-hours logic
npm run test:rules  # Firestore security rules against the local emulator (needs Java)
```

## Known limitations

- Windows only. The trackers use Windows process names.
- Email/password sign-in only.
- The installer is unsigned until you add a code-signing certificate, so SmartScreen warns on first install.
- Detection of RingCentral web calls is a heuristic (audio playing, or a meeting room open).
- Ending the app from Task Manager can't be blocked. It is detected and alerted instead.
