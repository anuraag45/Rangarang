# Test report

Verified Rangarang at commit `19eec09` on 12 December 2026.

## Environment

| Item | Verified value |
| --- | --- |
| OS | Windows with Ubuntu WSL2 |
| Runtime | Node.js 24.16.0 and npm 11.18.0 |
| Database | PostgreSQL 18.7 on WSL |
| Automated tests | Vitest 5.1.2. Backend suites used `etb_test`; frontend suites used Testing Library and jsdom with a scripted API. |
| Browser | Chromium 149.0.7827.55 at 1280×900 and 390×844, using Vite preview and the real Express API on `etb_dev`. |

## Setup and automated checks

Both databases were checked independently. PostgreSQL accepted connections on `127.0.0.1:5432` after WSL started. The local checkout had no `backend/.env`. For this run, the existing database connection settings were loaded privately and only the development process was pointed at `etb_dev`. The API used a temporary JWT secret. The test database retained its separate `etb_test` target.

| Directory | Command | Result |
| --- | --- | --- |
| Both packages, clean copy of `19eec09` | `npm ci --no-audit --no-fund` | Both exited 0. 179 backend and 116 frontend packages installed. |
| Windows shell | `wsl -d Ubuntu -- pg_isready -h 127.0.0.1 -p 5432` | Exit 0. Accepting connections. |
| `backend/` | `npm run db:migrate:test` | Exit 0. `etb_test` was up to date. |
| `backend/` | `npm run db:migrate` | Exit 0. `etb_dev` was up to date. |
| `backend/` | `npm run admin:create -- --name "Rangarang Demo Admin" --email <demo-email>` | Exit 0 with a generated password supplied through the process environment. |
| `backend/`, clean copy | `npm start` | The real API started, and a protected request without a token returned HTTP 401. |
| `frontend/`, clean copy | `npm run dev -- --host 127.0.0.1 --port <local-port> --strictPort` | The home page returned 200. The real proxied API returned 401 for the same unauthenticated request. |
| `backend/` | `npm test` | Exit 0. Stage 1 passed 139 tests in 13 files. Stage 2 passed 4 tests in 2 files. |
| `frontend/` | `npm test` | Exit 0. 59 tests passed in 11 files. |
| `backend/` | `npm run typecheck` and `npm run build` | Both exited 0. |
| `frontend/` | `npm run typecheck` and `npm run build` | Both exited 0. |

**Total: 202 tests passed in 26 files.**

The backend suites cover authentication and roles, event search and management, booking-time price snapshots, cancellation ownership, and transaction rollback. The committed-data tests cover contention for the last seat, concurrent cancellation, and a booking that waits on a lock until after the event starts. The frontend suites cover the user and admin flows, uncertain outcomes, accessible controls, and opt-in sound and cancellation feedback. No coverage percentage was measured.

## Real PostgreSQL browser journey

The admin signed in and created three demo events through the UI. The regular user registered, searched for the event, booked it, and cancelled from **My Bookings**. The target event started with 120 seats at ₹1,499.00 per ticket. The UI, HTTP response, and stored rows agreed on the total, seats and booking status.

| Viewport | Booking | Exact total | Seats before → booked → cancelled | API result |
| --- | --- | --- | --- | --- |
| Desktop, 1280×900 | 2 tickets | ₹2,998.00 (299800 paise) | 120 → 118 → 120 | Book HTTP 201, cancel HTTP 200 |
| Mobile, 390×844 | 1 ticket | ₹1,499.00 (149900 paise) | 120 → 119 → 120 | Book HTTP 201, cancel HTTP 200 |

Both stored bookings were marked cancelled and had a cancellation timestamp. The restored seat count appeared again in Events. The booking and cancellation actions fit inside both viewports, and the Events page did not overflow horizontally. Attempting to delete the booked event through the admin UI returned HTTP 409 and kept the event and booking history.

Cleanup was limited to the fixture codes `S99-99BDD2-LAN`, `S99-99BDD2-FIN`, `S99-99BDD2-MOON`, and the two throwaway accounts for this run. A transaction removed 2 booking rows, 3 events, and 2 users. A follow-up query found zero of those rows. The [README screenshot gallery](../README.md#screenshots) contains the captures from this run. The admin list image is cropped to the demo row to keep existing development data out of the screenshot.

### Step 99 closeout

A separate Chromium run at `19eec09` used the real API on `etb_dev` at 1280×900. The user booked two tickets at ₹625.50 each, totaling ₹1,251.00, against disposable event `S99-CLOSE-E5898750`.

- Before cancellation, **My Bookings** showed exactly one matching booking. The history API and PostgreSQL each returned one matching record.
- After cancellation and a reload of **My Bookings**, the same booking appeared exactly once with status **Cancelled**.
- After a separate reload of **Events**, the event showed **12 seats left**. The API and PostgreSQL confirmed the restored count. Inventory moved **12 → 10 → 12**.

Cleanup removed the disposable booking, event and two accounts. Follow-up queries confirmed zero remaining fixture rows.

## Live deployment verification

[Rangarang](https://rangarangg.vercel.app) serves the frontend on Vercel. The frontend calls the API on Render, which uses PostgreSQL.

The project author manually verified booking, cancellation, restoration of seat inventory after cancellation, and admin event management on the live deployment. These checks are separate from the 202 automated tests and the local PostgreSQL browser runs above.

The public frontend returned HTTP 200 on 12 December 2026. The exact deployed frontend and API Git revisions could not be verified.

## Separate stub evidence and verification limits

The Step 98.1 Chromium run used a local stub to interrupt HTTP 201 and HTTP 200 response bodies. It checked booking recovery after failed and successful history loads, the acknowledgement step, and cancellation refresh. That evidence is separate from the real PostgreSQL journey above, which used successful HTTP responses. The real journey covered Chromium on Windows at the two listed viewports.

## Frontend build size

These are Vite production build gzip figures. The limits are project targets.

| Asset | Gzip | Target | Difference |
| --- | ---: | ---: | ---: |
| JavaScript | 108.43 kB | 107 kB | 1.43 kB over |
| CSS | 8.32 kB | 8 kB | 0.32 kB over |

## Final enhancement regression

Verified the GREEN application revision `b196da9` on 12 December 2026. The Step 4 baseline at `9db4178` passed 283 automated tests before the waitlist work.

| Check | Result |
| --- | --- |
| Backend `npm test` | 197 passed in 21 files, including 10 committed-data tests against PostgreSQL 18.7 on loopback `etb_test`. |
| Frontend `npm test` | 104 passed in 16 files. |
| Both packages `npm run typecheck` and `npm run build` | Passed. |
| Both packages `npm audit` and `npm audit --omit=dev` | Zero reported advisories. |
| Linting | Not configured. |

**Total: 301 tests passed in 37 files.** The final backend rerun passed after keeping the local WSL instance active. The first rerun lost its PostgreSQL connection during the contention suite.

| Waitlist change | RED | GREEN |
| --- | --- | --- |
| Database and API | `148f973` | `a0f0436` |
| Frontend | `9944f65` | `b196da9` |

### Database and security

- Authenticated `GET /api/waitlist` lists the current user's memberships and live seat counts. `POST /api/waitlist/:eventId` creates an entry for an upcoming sold-out event or returns the existing membership. `DELETE /api/waitlist/:eventId` removes the current user's entry. Started events can still be left. Deleting an event removes its memberships.
- PostgreSQL contention tests covered duplicate joins, a join waiting on an event lock past the event start, last-seat booking, booking at the start boundary, concurrent cancellation, and concurrent check-in and cancellation. Ownership checks covered waitlists, bookings and tickets. Admin routes reject regular users.
- A disposable local schema started with the same three recorded migrations as Render and synthetic existing users, bookings and events. The configured migration runner applied the four pending migrations in order. Existing passwords, pricing, inventory and booking status were preserved. A repeat run had no work. Constraint checks confirmed unique memberships and cleanup on event deletion.
- The waitlist uses the normal booking endpoint when seats open. Joining does not grant priority or reserve a seat. The code, dependencies, migration history and application routes contain no email confirmation, event update notification, payment or refund implementation.

### Browser regression

Chromium 149.0.7827.55 used the production frontend build, the real Express API and disposable PostgreSQL data at 1280×900 and 390×844.

- Created and edited an event as admin, followed a protected event link through registration, and opened the same event from search results. Verified event details, venue map, accessibility information and the disabled booking control while sold out.
- Joined sold-out events and refreshed the waitlist after a cancellation, an admin capacity increase and an event deletion. Booked open seats from the waitlist at the displayed price, then left the waitlist.
- Opened an owner-scoped digital ticket and independently decoded its QR on screen, in the downloaded HTML and in the print PDF. Cancellation invalidated the ticket and restored seats.
- Verified group check-in with controlled camera input, camera shutdown, mobile permission-denial fallback, confirmed admission, and cancellation after admission. No physical device was tested.

[Event details](screenshots/13-event-details.png) · [Desktop waitlist](screenshots/14-my-waitlist.png) · [Mobile waitlist](screenshots/15-mobile-waitlist.png) · [Digital ticket](screenshots/16-digital-ticket.png) · [Organizer check-in](screenshots/17-organizer-check-in.png). All screenshots use disposable local data.

### Pre-release production gate

[Vercel frontend](https://rangarangg.vercel.app/) and [Render API](https://rangarang-demo-backend.onrender.com/) answered over HTTPS. Existing frontend deep links served HTML and an unauthenticated request to `/api/events` returned HTTP 401. The public `/waitlist` and `/api/waitlist` routes returned HTTP 404. The deployed Git revisions and Vercel project settings could not be verified.

Render is configured to build from `main` in its connected backend repository and migrate before starting the API. The database is on the free plan, which requires a separately captured logical backup. A production backup remains unavailable through the connected Render tools. A separate rehearsal with PostgreSQL 18.7 restored a custom-format pg_dump archive into an isolated local schema and preserved synthetic account hashes, booking totals and status, and event inventory. No production deployment, migration or data write was performed. Release remains gated on a verified backup and restore, production configuration and routing review, and matching frontend and backend revisions. [Render backup documentation](https://render.com/docs/postgresql-backups)

Step 7 passed and local final regression passed. Step 8 deployment is blocked. The root README and AI conversation exports are still owner-managed submission deliverables. The native enhancement conversation was retained.

## Production release on 13 December 2026

The owner created a private PostgreSQL custom-format backup over verified TLS. The archive SHA-256 was `3575050c0aa7ec0e05e96e7da4092e8ef0d1ab9914f7704593135e56e5cd50cd`. The restore ran in a fresh local PostgreSQL 18 cluster reachable through a Unix socket. The four pending migration files passed against the restored production data inside a rolled-back transaction, preserving the row counts and leaving the backup archive unchanged.

| Component | Previous release | Verified live release |
| --- | --- | --- |
| Application source | `19eec09` for the previous Render release | `b196da9a8c88c7c4653ae6b458fb306e7776e3a0` |
| Render backend | `1687993` | `5504047f536ebb549d34f38ecabe564ce9b3a275`, deploy `dep-dcep7gvlk1mc73c720h0` |
| Vercel frontend | `dpl_Eiu5g16ok1SkypLog6AW7bfxBRDm` | `dpl_3xqs3n9wZRWnab8SzDd2669bRtuB` |

The Render release commit contains the exact approved backend tree. The service applied all four additive migrations at startup. The recorded migration count reached seven, and production user, event and booking row counts matched the restored backup. Once Render was live, the approved static frontend was promoted to the production domain. The public bundle and release metadata matched the approved source. Vercel has no production project environment variables. The release routes `/api/*` to Render ahead of the SPA fallback.

### Production smoke checks

- Each public host returned HTTPS JSON HTTP 401 across 16 protected event, admin, booking, cancellation, ticket, check-in and waitlist endpoints. Empty registration and login requests returned HTTP 400 on both hosts.
- Desktop and mobile Chromium opened nine protected SPA deep links, loaded the approved bundle, rendered sign-in and registration, and preserved the intended event through the authentication routes.
- The preview CLI created a temporary automation bypass credential. It was revoked and Vercel Authentication remained enabled.
- In production, an existing demo attendee signed in, filtered events by name, opened a shareable event details page and checked its venue map and cancellation policy, and opened and dismissed the booking dialog. My Bookings loaded three existing rows, a cancelled ticket displayed as invalid without a QR or print and download controls, and the empty waitlist loaded and refreshed. The organizer screen denied access to the attendee.
- An existing demo admin opened Manage events and the create and edit forms without saving. The organizer dashboard showed the camera scanner control. Manual lookup rejected an unknown reference and a cancelled booking, and displayed a confirmed booking with an explicit admission button. The admin could not open that booking owner’s digital ticket.
- Production smoke checks wrote no application records. Admission was left unconfirmed, and the database still showed zero attendance rows and seven applied migrations. Successful booking and cancellation, QR decoding and simulated scanner admission were exercised against isolated PostgreSQL in the full regression above.

[Live frontend](https://rangarangg.vercel.app/) · [Live backend](https://rangarang-demo-backend.onrender.com/) · [Frontend deployment](https://vercel.com/anuraag45s-projects/rangarang/3xqs3n9wZRWnab8SzDd2669bRtuB)

Submission remains pending the owner-managed root README and conversation exports.

## Final submission verification on 13 December 2026

| Check | Result |
| --- | --- |
| Backend tests on the local PostgreSQL 18 test database | 197 passed in 21 files, including 10 committed-data tests |
| Frontend tests | 104 passed in 16 files |
| Backend and frontend type checks and production builds | Passed |
| npm dependency audits | Zero reported advisories for both full dependency trees and both production-only trees |
| Live Vercel and Render | Frontend and protected deep links returned HTTP 200. The deployed frontend asset matched the local production build. |
| Demo reviewer account | Login returned HTTP 200 with an administrator role. The admin lookup reached input validation with that token and returned HTTP 401 without it. |
| Demo database | Render reported the dedicated Rangarang demo PostgreSQL database with seven applied migrations and one matching reviewer administrator account. |

The live checks used read-only requests and made no application data changes. Automated booking and cancellation tests ran against the local test database.
