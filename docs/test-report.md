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
