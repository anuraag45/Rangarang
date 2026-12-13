# Rangarang

## Project Overview

Rangarang is a full-stack event ticket booking system for the Incubyte TDD kata. Attendees need to find upcoming events, see what is available, and manage their own bookings. Administrators need to manage event capacity and verify tickets at the venue.

The React application uses a TypeScript REST API backed by PostgreSQL. For each accepted booking, the API reserves seats and records the booking in one transaction. This keeps the displayed inventory and booking records consistent when requests compete for the same seats.

[Open the live application](https://rangarangg.vercel.app/)

## Features

| Attendees | Administrators |
| --- | --- |
| Register, sign in, and browse upcoming events. Filter by name, venue, category, date range, or price range. | Create, edit, and delete events, and add seats through the Manage events screen. |
| Open shareable event details with the schedule, venue map link, price, availability, cancellation policy, and any description or accessibility information supplied by the organizer. A protected event link returns the attendee to the event after sign-in. | Manage event descriptions, optional end times, and accessibility notes. |
| Choose a ticket quantity, confirm a booking, and review or cancel eligible bookings from My Bookings. | Look up a ticket by booking reference or browser camera scan, then confirm admission for the whole booking. |
| Open an owner-only digital ticket with the original booking total, group quantity, booking reference, and QR code. Confirmed tickets can be downloaded as standalone HTML or printed. | See valid, invalid, cancelled, and previously checked-in tickets, including the original admission time when recorded. |
| Join the waitlist for a sold-out upcoming event or leave an existing membership. My Waitlist shows current seat counts when opened or refreshed, with a link to book through the usual flow when seats return. | |

## Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML5, CSS3, React 19, React Router 8, TypeScript, Tailwind CSS 4, Vite 8 |
| Backend | Node.js 24, TypeScript, Express 5, Zod, bcryptjs, jose |
| Database | PostgreSQL 18.7 in the verified local and production environments, with node-postgres and node-pg-migrate |
| Tickets and scanning | qrcode-generator and jsQR run in the browser. The scanner uses the browser camera API. |
| Tests | Vitest 5, Supertest, React Testing Library, jsdom, and separate Chromium verification |

The interface uses [Anek Latin](https://github.com/EkType/Anek), hosted through Fontsource, and [Lucide React icons](https://lucide.dev/license).

## System Architecture

The React SPA handles screens, forms, and session state through a typed fetch client. Express routes validate HTTP input and enforce authentication and role checks. Services coordinate auth, event, and booking operations. PostgreSQL repositories use parameterized SQL and own transactions and locking. The waitlist and check-in routers use their repositories directly. The application receives repositories as dependencies so integration tests can inject an isolated PostgreSQL client.

### Booking and cancellation

1. **Book.** Lock the event row, then check the database clock and the seats available. Reserve the requested quantity and insert the booking with a copy of the unit price in the same transaction. A failed insert rolls back the reservation.
2. **Cancel.** Lock the caller's booking first and then its event. Confirm that the booking is still confirmed and the event has yet to start. Mark it cancelled and restore its seats in the same transaction.
3. **Check in.** Lock the same booking row used for cancellation. Confirmed bookings can insert one attendance row per booking. The row records the admin and timestamp. The booking status, price, and inventory stay unchanged.

### Engineering decisions

- Money is stored in whole paise. The booking retains the original unit price and computes the total using PostgreSQL `bigint`. The API sends `totalPricePaise` as a decimal string to preserve precision in JavaScript.
- Event times use `timestamptz`, and the API returns ISO 8601 UTC timestamps. The browser formats them in the viewer's time zone. The database clock is checked after acquiring locks so a request that waits until the event starts cannot slip past the cutoff.
- Foreign keys preserve booking history. Unique keys enforce event codes, QR identifiers, one attendance row per booking, and one waitlist entry per user and event. Waitlist joins check the event under a shared lock so they cannot race an inventory change.
- A stable booking reference supports manual lookup. One opaque, unique QR identifier covers the full group. The browser generates and reads QR codes locally. The organizer verifies live booking status before admission.
- If a booking response is lost, the app asks the attendee to review My Bookings before offering another attempt for that event. After an uncertain cancellation, it refreshes booking history. Both flows avoid silently repeating a write.

### Project directory

```text
backend/
  migrations/                   Versioned SQL and database constraints
  src/
    auth/                       Registration, login, JWTs, and role checks
    events/                     Event validation, discovery, and administration
    bookings/                   Booking history, cancellation, and ticket issuance
    check-ins/                  Organizer ticket lookup and attendance
    waitlist/                   Owner-scoped memberships and live availability
    db/                         PostgreSQL helpers and transactions
    http/                       Shared response and validation helpers
    scripts/create-admin.ts     Local administrator provisioning
    app.ts, config.ts           Express composition and environment validation
    main.ts, server.ts          Startup, schema checks, and shutdown
  test/
    integration/                PostgreSQL-backed HTTP and repository tests
    committed-data/             Locking and concurrency tests
    support/                    Shared test fixtures
frontend/
  src/
    api/                        Typed requests and responses
    auth/, session/             Sign-in, registration, and session state
    events/, bookings/          Event discovery, details, bookings, and tickets
    admin/, waitlist/           Event management, check-in, and waitlist screens
    layout/, ui.tsx             Shared navigation and controls
    App.tsx                     SPA routes and access guards
  test/                         UI tests with a scripted API
docs/
  screenshots/                  Application captures
  test-report.md                Local regression and production evidence
prompts/                        Native AI conversation exports
```

## Local Setup and Installation

Use Git, Node.js 24.x with npm, and PostgreSQL. The package manifests specify Node.js `^24.0.0`. The documented verification used Node.js 24.16, npm 11.18, and PostgreSQL 18.7.

### 1. Get the source

Use the assessment repository URL or the verified Git bundle supplied with the submission.

```bash
git clone <repository-url-or-bundle-path> rangarang
cd rangarang
```

### 2. Create the local databases

Run these commands as the local PostgreSQL administrator. Use `etb_dev` for the application and reserve `etb_test` for the backend suite.

```bash
sudo -u postgres createuser --pwprompt etb
sudo -u postgres createdb --owner=etb etb_dev
sudo -u postgres createdb --owner=etb etb_test
```

The password prompt sets the password for the local role that owns both databases. If you run PostgreSQL outside Linux or WSL, perform the same operations with your installation's administrator account.

### 3. Install and configure the API

From the repository root, copy the tracked template and install the backend lockfile dependencies.

```bash
cd backend
npm ci
cp .env.example .env
```

On PowerShell use `Copy-Item .env.example .env`. Edit `backend/.env` locally using these example values.

| Variable | Local value |
| --- | --- |
| `PORT` | `3000` |
| `PGHOST` | `127.0.0.1` |
| `PGPORT` | `5432` |
| `PGDATABASE` | `etb_dev` |
| `PGUSER` | `etb` |
| `PGPASSWORD` | Password chosen for the local `etb` role |
| `JWT_SECRET` | Generated local secret of at least 32 characters |

Generate a local JWT secret and put it in `.env`.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
npm run db:migrate
```

The seven migrations create the core tables and add event metadata, QR identifiers, attendance, and waitlist memberships. Re-running the migration command only applies migrations that are still pending. Shell environment variables take precedence over `.env`. Keep credentials in ignored local environment files or your host's secret settings.

### 4. Provision an admin and start the API

Use one of these commands from `backend/`. Public registration creates regular users. The admin command requires a password of at least eight characters and at most 72 UTF-8 bytes, and rejects an email already in use.

#### Bash

```bash
read -rsp 'Admin password: ' ADMIN_PASSWORD
printf '\n'
export ADMIN_PASSWORD
npm run admin:create -- --name 'Demo Admin' --email admin@example.test
unset ADMIN_PASSWORD
```

#### PowerShell 7

```powershell
$env:ADMIN_PASSWORD = Read-Host -MaskInput 'Admin password'
try {
  npm run admin:create -- --name 'Demo Admin' --email admin@example.test
} finally {
  Remove-Item Env:ADMIN_PASSWORD
}
```

Start the API from `backend/`.

```bash
npm start
```

The API builds TypeScript and checks the environment and database schema before serving requests at `http://localhost:3000/api`.

### 5. Start the frontend

From the repository root in a second terminal, run these commands.

```bash
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173` and register an attendee or sign in with the admin account. Sign in as admin and create a future event to populate a fresh database. Vite forwards `/api` requests to `http://localhost:3000` by default. Set `API_PROXY_TARGET` before starting Vite if your API uses a different origin.

## API Reference

Send JSON with `Content-Type: application/json` for requests with a body. Every protected route requires `Authorization: Bearer <token>`. Login issues a one-hour HS256 JWT. Protected requests without valid authentication return `401`. Regular users receive `403` at admin endpoints, and someone else's booking or ticket returns `404`. Handled errors have an `error` object with a `code` and `message`.

| Method and endpoint | Access | Effect or response |
| --- | --- | --- |
| `POST /api/auth/register` | Public | Create a regular user with `name`, `email`, and `password`. Returns `201` with the public user. |
| `POST /api/auth/login` | Public | Authenticate with `email` and `password`. Returns `200` with `accessToken`. |
| `GET /api/events` | Signed in | List upcoming events, earliest first. |
| `GET /api/events/search` | Signed in | Filter upcoming events by `name` and `venue` (case-insensitive substring), `category` (case-insensitive exact match), `from` and `to` (inclusive ISO timestamps), or `minPricePaise` and `maxPricePaise` (inclusive whole paise). |
| `GET /api/events/:id` | Signed in | Get event details with nullable `description`, `endsAt`, and `accessibilityInfo`. |
| `POST /api/events` | Admin | Create an event with `code`, `name`, `venue`, `category`, `startsAt`, `ticketPricePaise`, and `seatsAvailable`. Accepts the optional metadata above and returns `201`. |
| `PUT /api/events/:id` | Admin | Update the event fields while preserving seat counts. Omitted metadata stays as stored and an explicit `null` clears it. |
| `DELETE /api/events/:id` | Admin | Delete an event with no bookings. Returns `204` or `409 EVENT_HAS_BOOKINGS`. |
| `POST /api/events/:id/add-seats` | Admin | Increase capacity and available seats by a positive whole number such as `{"seats":50}`. |
| `POST /api/events/:id/book` | Signed in | Reserve seats using a body such as `{"tickets":2}`. Returns `201` with the booking. |
| `GET /api/bookings/me` | Signed in | List only the caller's bookings, newest first, with their event information. |
| `POST /api/bookings/:id/cancel` | Booking owner | Cancel a confirmed booking before the event starts and return its seats. |
| `GET /api/bookings/:id/ticket` | Booking owner | Get the digital ticket. The first owner access can issue a QR identifier for an older confirmed booking. Cancelled tickets return no QR payload. |
| `POST /api/admin/check-ins/lookup` | Admin | Look up live status with `{"identifier":"RR-123"}` or a scanned QR payload in `identifier`. This does not record admission. |
| `POST /api/admin/check-ins` | Admin | Confirm full-booking admission with `{"reference":"RR-123"}`. Returns `201` on success and `409` for cancelled or previously checked-in bookings. |
| `GET /api/waitlist` | Signed in | List the caller's memberships with current event availability. |
| `POST /api/waitlist/:eventId` | Signed in | Join the waitlist for an upcoming sold-out event. Returns `201` for a new membership and `200` for an existing eligible membership. |
| `DELETE /api/waitlist/:eventId` | Signed in | Delete the caller's membership. Returns `204` for a valid event ID even if there is no membership. |

## Business Rules

- Every event has a unique ID and event code, a name, venue, category, start date and time, ticket price, and available seat count. Creating or updating an event with an existing code returns an error.
- Event discovery and booking require sign-in. Only admins can create, edit, delete, and add seats. Events with booking history are protected from deletion.
- A booking quantity must be a whole number from 1 to the available seat count. The API rejects invalid quantities with an error and leaves inventory unchanged. A successful booking decreases availability by exactly the quantity booked.
- An event can only be booked before it starts. The interface disables booking for started and sold-out events, and the API independently enforces availability and the start cutoff.
- A booking records the attendee, event, ticket quantity, original unit price, exact total, booking time, and status. Status is either `confirmed` or `cancelled`.
- Only the booking owner can cancel, and only once before the event starts. Cancellation marks the booking as cancelled and restores exactly the booked quantity. Earlier check-in leaves this cancellation right intact.
- Optional event end times must be later than the start. One QR represents the full booking. Only confirmed bookings can be admitted, once, by an admin. A cancelled ticket cannot be admitted.
- Waitlist membership is available for upcoming sold-out events. It is scoped to the signed-in account and does not change inventory. When seats reopen, all users book through the same endpoint.

## Testing and TDD

The project uses Red–Green–Refactor. A failing test records the intended behaviour before the smallest passing implementation. Refactors are separate when they improve the code with the tests still green. For the waitlist, the backend RED and GREEN commits are `148f973` and `a0f0436`. The frontend RED and GREEN commits are `9944f65` and `b196da9`. AI-assisted commits include co-author trailers.

| Suite | Passing tests |
| --- | ---: |
| Backend unit and transactional integration | 187 |
| Backend PostgreSQL committed-data tests | 10 |
| Frontend | 104 |
| **Total** | **301** |

Create `backend/.env.test` from `backend/.env.example` and set `PGHOST=127.0.0.1`, `PGPORT=5432`, `PGDATABASE=etb_test`, and the local `PGUSER` and `PGPASSWORD`. Ensure inherited `PG*` variables are clear or point to the isolated test database before running migrations. The tests verify the database name and the application server refuses to start on `etb_test`.

```bash
cd backend
cp .env.example .env.test
# Set the test database values above before running the next command.
npm run db:migrate:test
npm test
npm run typecheck
npm run build
```

Run that block from the repository root after installing dependencies. On PowerShell replace the copy command with `Copy-Item .env.example .env.test`. With PostgreSQL running in WSL, keep the distribution active for the duration of the suite.

From the repository root in a separate terminal, run these commands.

```bash
cd frontend
npm test
npm run typecheck
npm run build
```

Verification covered owner-only access, admin authorization, bcrypt's UTF-8 byte limit, last-seat contention, the event-start cutoff under a lock, duplicate cancellation, simultaneous waitlist joins, and competing cancellation and check-in. Type checks and production builds passed for both packages. Chromium tested desktop and mobile viewports against an isolated PostgreSQL-backed API and independently decoded the screen, download, and print QR codes. [Test report](docs/test-report.md)

## Application Screenshots

These captures use local demonstration data. The event details, digital ticket, organizer check-in, and waitlist captures use the final production build against an isolated API and database.

| Attendee screen | Attendee screen |
| --- | --- |
| **Sign in** ![Sign-in form with empty credential fields](docs/screenshots/01-sign-in.png) | **Upcoming events** ![Upcoming events and ticket availability](docs/screenshots/02-upcoming-events.png) |
| **Search and filters** ![Event results filtered by name, category, and price](docs/screenshots/03-search-and-filters.png) | **Event details** ![Sold-out event details, venue, accessibility, and waitlist action](docs/screenshots/13-event-details.png) |
| **Booking** ![Ticket quantity and total in the booking dialog](docs/screenshots/04-book-tickets.png) | **Confirmation** ![Successful booking confirmation](docs/screenshots/05-booking-confirmed.png) |
| **My Bookings** ![Booking history with a confirmed demo booking](docs/screenshots/06-my-bookings.png) | **Cancellation** ![Booking cancellation confirmation dialog](docs/screenshots/07-cancel-booking.png) |
| **Digital ticket** ![A digital ticket with a disposable demo QR code](docs/screenshots/16-digital-ticket.png) | **My Waitlist** ![Waitlisted events with refreshed seat counts](docs/screenshots/14-my-waitlist.png) |
| **Mobile events** ![Upcoming events at a mobile viewport](docs/screenshots/12-mobile-upcoming-events.png) | **Mobile waitlist** ![Availability and booking actions on the mobile waitlist](docs/screenshots/15-mobile-waitlist.png) |

| Administrator screen | Administrator screen |
| --- | --- |
| **Manage events** ![Edit, add seats, and delete controls on a demo row](docs/screenshots/08-admin-manage-events.png) | **New event** ![Administrator event creation form](docs/screenshots/09-admin-new-event.png) |
| **Add seats** ![Add seats dialog](docs/screenshots/10-admin-add-seats.png) | **Protected booking history** ![Deletion refused because the event has bookings](docs/screenshots/11-admin-delete-refused.png) |
| **Organizer check-in** ![Valid demo ticket awaiting explicit admission confirmation](docs/screenshots/17-organizer-check-in.png) | |

## Production Deployment

Vercel serves the SPA at [rangarangg.vercel.app](https://rangarangg.vercel.app/) and forwards `/api/*` to the Render API at `https://rangarang-demo-backend.onrender.com`. Vercel serves `index.html` for frontend deep links. Render runs the Express API and connects it to managed PostgreSQL.

The 13 December 2026 release aligned both hosts to application source `b196da9`. Render ran backend release commit `5504047`, and Vercel promoted deployment `dpl_3xqs3n9wZRWnab8SzDd2669bRtuB`. A production backup was restored into an isolated local cluster before the release. Four additive migrations were rehearsed on that copy and applied on Render, bringing the recorded total to seven while preserving the release-time account, event, and booking counts.

Live smoke tests verified HTTPS, API routing, protected deep links, attendee and admin access, booking history, cancelled ticket invalidation, waitlist refresh, and organizer lookup. The live checks left admission unconfirmed and wrote no application records. Full booking, cancellation, QR decoding, and simulated admission were verified separately against isolated PostgreSQL. [Production release evidence](docs/test-report.md#production-release-on-13-december-2026)

### Demo reviewer credentials

Use this demo administrator account on the [live Rangarang demo](https://rangarangg.vercel.app/). Its privileges apply to event management and organizer check-in in the dedicated demo environment.

- Admin email `rangarang-review-admin@example.invalid`
- Admin password `88efa84204976fdcb7440aeb580688d4`

The final submission check verified sign-in, the administrator role, protected API access, and the account in the dedicated Render demo database.

## Known Limitations / Future Work

- Email confirmations and event update notifications are deferred. Payments and refunds are outside scope.
- The waitlist tracks availability on visit or refresh. It provides no automatic notifications, reservations, priority, or booking guarantees.
- Camera scanning was tested with controlled fixtures and simulated mobile permission denial. Physical device cameras were outside the verified test coverage. Manual booking reference lookup is available.
- The admin form requires a future start, but the API accepts a past start on create or update. Discovery excludes those events and the booking endpoint rejects them.
- Sessions expire after one hour and require sign-in again. Event and booking lists have no pagination.
- Existing password hashes retain their original bcrypt behaviour. Newly set registration and admin passwords are limited to 72 UTF-8 bytes.
- Unhandled Express errors, malformed JSON, and unmatched routes can return default HTML responses. Linting and coverage reporting are unconfigured.

## My AI Usage

### Tools Used

- **Kiro.dev (Claude):** Project scaffolding, test generation, feature implementation, debugging, and refactoring.
- **ChatGPT:** Problem analysis, architectural discussions, development planning, reviewing implementation decisions, and identifying edge cases.
- **OpenAI Codex:** Further implementation, regression testing, bug fixes, documentation, and final verification.

I used ChatGPT in Incubyte2 to evaluate proposed enhancements against the assessment, then used Codex to implement and test the changes. During submission preparation, I used Codex to check the conversation exports for privacy and verify the Git bundle.

### How I Used AI

**Problem Analysis:** Rather than starting directly with implementation, I focused on understanding the relationships between users, events, bookings, and ticket availability. I used AI to explore how these relationships translate into business rules, database operations, API endpoints, and application behaviour.

**Architecture:** I evaluated technical decisions based on the problems they solve. For example, checking ticket availability separately from creating a booking could allow concurrent requests to overbook an event. Performing these operations within a database transaction with appropriate locking protects ticket inventory and maintains data consistency.

**TDD Workflow:** I used AI to generate tests and implement features incrementally. The workflow followed Red-Green-Refactor, with expected behaviour established before implementation. Test results and Git checkpoints were used to track development and detect regressions.

**Where I Challenged and Corrected AI:**

- **Uncertain booking outcomes:** A failed or unreadable server response does not necessarily mean a booking failed. The database may already have committed the transaction. I required the guard to apply to the affected event during the current signed-in app session. The guard stays until My Bookings loads successfully and the user explicitly acknowledges checking it. Other events remain bookable.
- **Asynchronous audio behaviour:** A suspended browser AudioContext could delay the booking confirmation sound. I required visual confirmation to remain independent of audio playback and prevented delayed audio from playing after the confirmation had already occurred. This ensured an optional feature did not interfere with the primary booking workflow.

**Verification:** I used automated tests, PostgreSQL integration tests, real-browser checks, type checking, build checks, and Git history reviews. AI-generated reports served as supporting information rather than proof of correctness.

### Reflection

- **What helped:** AI accelerated repetitive implementation, helped identify edge cases, and allowed me to explore alternative technical approaches.
- **What didn't:** AI sometimes focused on making individual features work without fully considering their interactions, asynchronous behaviour, or uncertain application states.
- **What I would do differently:** I would define failure scenarios and acceptance criteria more thoroughly before implementation and maintain a record of architectural decisions throughout development.

The most valuable lesson from this project was understanding the difference between code that works under expected conditions and a system that remains reliable when those conditions change. AI assisted with implementation, but evaluating behaviour, questioning decisions, and validating the solution remained my responsibility.

## AI chat history

The selected conversations are in `prompts/`. Native JSON, JSONL, and Kiro ZIP formats are retained with privacy redactions. Incubyte2 is the supplied Markdown copy of the ChatGPT conversation. It includes the final response from the shared snapshot.

- ChatGPT: [Incubyte1 native export](prompts/chatgpt-incubyte1.json) and [Incubyte2 transcript](prompts/incubyte2.md)
- Kiro: [assessment and first implementation](prompts/kiro/kiro-session-sess_a475bfce-ca3b-4198-8300-bd9e483d4498.zip), [authentication and admin verification](prompts/kiro/kiro-session-sess_7f2a651f-0678-4d2e-9618-dc5e371bd2d3.zip), and [Rangarang redesign](prompts/kiro/kiro-session-sess_bf429f48-31c3-4f54-a7e7-526d52890ac2.zip)
- Codex: [handoff readiness](prompts/codex/rollout-2026-12-11T23-59-58-01a2665e-7f65-74c1-86cd-9775e111f2ec.jsonl), [Codex-sec audit and finalization](prompts/codex/rollout-2026-12-12T18-00-18-01a26a3b-92ad-7423-9fd5-4dd97c75ef39.jsonl), and [three linked subagent logs](prompts/codex/Subagents/)
