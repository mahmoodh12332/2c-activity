# Desktop app: features built so far

For product owner review · 14 Dec 2026 · Windows app, built up to Client-Session 3. Tested against a test version of the server; the real server and admin panel are in progress (Dev 1).

**Setup and sign-in**
- Each PC is linked to its organization by a client key; a PC without a valid key does not track.
- Employees sign in with their 2C Health username and password, checked by the company server.
- Stays signed in after a restart, also offline.
- Consent notice before tracking starts.
- While signed out, the sign-in window stays on top of every monitor (reminder only, never locks the PC) and is hidden from screen capture.

**Tracking**
- Timer starts at sign-in and shows time worked and breaks today.
- Apps and window titles; websites with full addresses and page titles (domain-only setting).
- Admin can exclude apps and websites.
- Activity level: seconds with keyboard or mouse use. Never what is typed, never screenshots.
- Calls: Zoom, RingCentral and any app using the microphone (Teams, Meet…).
- Internet outages.

**Breaks and sign-out**
- Pause with a reason (admin's list), Resume, Stop / Sign out, from the window or the taskbar icon.
- After the idle time: a 60-second "Still here?" warning on every monitor, then automatic sign-out; the idle time is not counted.
- A call delays the automatic sign-out, up to an admin limit.
- Locking the PC, sleep, switching user or shutting down Windows signs out at once.
- "My sessions today": the employee's own sign-ins, sign-outs and breaks.

**End-of-day report (EOD)**
- Written in the app: tasks with minutes, roadblocks, plan for tomorrow, notes.
- The day's apps, websites, calls and timeline shown beside it.
- Today and the 6 days before can be written or changed; older days are read only.
- Every save is kept as a version; if saved on two PCs, the employee merges the two.
- Stop / Sign out asks for today's report first. Offline, the employee can still sign out. Automatic sign-outs never wait.

**Data and reliability**
- Works offline: records are kept encrypted on the PC and uploaded every minute and before every sign-out.
- Sends live status (working, idle, on a break, offline) to the admin panel every minute.
- Admin setting changes reach the PC within a minute.
- Starts with Windows; restarted automatically if closed; "app closed unexpectedly" is reported.

**Not yet (planned)**
- Installer that sets the client key, update channel on the company server, code signing: Client-Session 4.
- Admin "end session" and "remove this computer": after the MVP.
