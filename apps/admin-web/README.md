# Activity Monitor Pro - Web admin panel (Angular 18)

Admin-only web app: Team status, per-person timelines, Reports with CSV export, Users and Settings.
Uses the Firebase project `desktop-activity` (config in `src/environments/environment.ts`).

| Command | What it does |
| --- | --- |
| `npm install` | Install packages (once) |
| `npm start` | Run locally at http://localhost:4200 and open the browser |
| `npm run build` | Production build in `dist/browser` (deployed by `firebase deploy --only hosting`) |
| `npm run build:file` | One self-contained `dist-file/Admin Panel.html` that opens by double-click |

Structure:

- `src/app/core`: Firebase setup, auth service (admin claim), route guards, live Firestore queries, CSV export
- `src/app/pages`: shell (sidebar), login, team, person, reports, users, settings, not-admin
- `src/app/shared`: Chart.js bar chart, status badge, stat card

Only accounts with the `admin` custom claim can enter. Employees use the desktop app.
