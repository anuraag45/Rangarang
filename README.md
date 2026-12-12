# Event Ticket Booking API

Express and TypeScript REST API backed by PostgreSQL.

## Prerequisites

- Node.js 24
- PostgreSQL, with a role that owns two databases:
  - `etb_dev` for running the API
  - `etb_test` for the automated tests

  The server and the admin script refuse to use `etb_test`, because the tests delete what they create.

Create the databases once, as the PostgreSQL superuser. For example, in Ubuntu or WSL:

```bash
sudo -u postgres createuser --pwprompt etb
sudo -u postgres createdb --owner=etb etb_dev
sudo -u postgres createdb --owner=etb etb_test
```

## Start the API from a clean checkout

```bash
cd backend
npm ci
cp .env.example .env        # then replace every placeholder in .env
npm run db:migrate          # creates the tables in etb_dev; safe to rerun
npm start                   # builds, then listens on PORT (default 3000)
```

Generate a `JWT_SECRET` of at least 32 characters with:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

On Windows, use `copy .env.example .env` instead of `cp`.

`npm start` checks the configuration before it listens. A missing or invalid variable stops it with a list of the problems; the list names variables and never prints their values. The server also stops if the database schema is missing. Press Ctrl+C to stop the server; it finishes open requests and then closes its database pool.

Variables that are already set in the environment take precedence over `.env`, so a deployment can provide them directly.

## Create an admin

Registration over HTTP only creates regular users. Create an admin with:

```bash
read -rsp 'Admin password: ' ADMIN_PASSWORD
printf '\n'
export ADMIN_PASSWORD
npm run admin:create -- --name "Demo Admin" --email admin@example.test
unset ADMIN_PASSWORD
```

In PowerShell:

```powershell
$env:ADMIN_PASSWORD = Read-Host -MaskInput 'Admin password'
try {
  npm run admin:create -- --name 'Demo Admin' --email admin@example.test
} finally {
  Remove-Item Env:ADMIN_PASSWORD
}
```

The prompt keeps the password out of shell history and command-line arguments. If the email is already registered, the script changes nothing and exits with an error.

Public registration and admin provisioning require at least 8 characters and at most 72 UTF-8 bytes. Existing bcrypt hashes and sign-in behavior are preserved. For accounts created before this limit, bcrypt only considers the first 72 bytes of a longer password. The stored hash cannot identify which accounts originally supplied a longer password.

## Run the tests

```bash
cp .env.example .env.test   # set PGDATABASE=etb_test and the same PG* credentials
npm run db:migrate:test
npm test
npm run typecheck
```

`npm test` runs in two stages. The first stage runs every suite that works inside a rolled-back transaction, in parallel. The second stage runs the tests in `test/committed-data/` one file at a time. Those tests commit real rows to check locking and concurrency, and delete them afterwards.

## Event details API

`GET /api/events/:id` requires a bearer token. It returns the event summary and `description`, `endsAt` and `accessibilityInfo` (each `null` if unset). `endsAt` is an ISO 8601 timestamp in UTC. Event details remain readable after the event starts. Missing or invalid event IDs return `404 EVENT_NOT_FOUND`.

Admin `POST /api/events` and `PUT /api/events/:id` accept the same optional fields. Use strings up to 5,000 characters for `description` and 1,000 for `accessibilityInfo`, or `null` to clear them. An `endsAt` timestamp needs an explicit time zone and must be strictly later than `startsAt`. A `PUT` that omits a metadata field keeps its stored value. List, search, create, update and seat-management response shapes remain unchanged.

Run `npm run db:migrate` before starting the updated API. The metadata migration adds nullable columns so existing events keep their original values.

The frontend uses `/events/:id` for shareable links. When serving the built SPA, forward `/api/*` to the API and serve `index.html` for client routes such as `/events/42` so direct visits and reloads reach React Router.

## Digital ticket API

`GET /api/bookings/:id/ticket` requires the booking owner's bearer token. It returns `reference`, `status`, `tickets`, `totalPricePaise` (the original decimal-string total), `event` (`name`, `venue`, `startsAt` in UTC) and `qrPayload`. Other users, including admins, get the same 404 as a missing booking. Ticket responses use `Cache-Control: private, no-store`.

The additive migration introduces nullable `bookings.ticket_qr_id`. The first successful ticket read for a confirmed booking assigns a random UUID v4. A unique index prevents collisions, and subsequent reads keep the same identifier. This supports existing records without a backfill and keeps issuance outside the booking and cancellation transactions.

The display reference is `RR-<booking id>`. The QR payload has the format `rangarang:ticket:v1:<uuid>` and identifies one booking for its entire ticket quantity. It carries no account, pricing, event or attendee data and cannot authorize any API action. Cancelled tickets return `qrPayload: null`. A downloaded or printed ticket is a snapshot. Future check-in must look up the identifier and verify the current booking status before admitting the group.

In My Bookings, **View ticket** opens `/bookings/:id/ticket`. Confirmed tickets can be printed in the browser or saved as standalone HTML with the QR embedded. The browser generates the QR locally without a network request.

## Organizer check-in API

Both requests require a signed-in admin and return private, non-cacheable responses. Send the booking reference or QR in the request body to keep QR identifiers out of URLs.

| Request | Body | Result |
| --- | --- | --- |
| `POST /api/admin/check-ins/lookup` | `{ "identifier": "RR-42" }` or a Rangarang QR payload | `200` with booking reference, event, ticket quantity, live booking status and attendance if recorded |
| `POST /api/admin/check-ins` | `{ "reference": "RR-42" }` | `201` with `checked_in`, or `409` with `already_checked_in` or `cancelled` and the live ticket details |

Both requests return `400` for malformed identifiers and `404` for unknown tickets. Each row in `booking_check_ins` admits the full booking quantity and records the database timestamp and the admin from the access token. Confirmation locks the booking before checking its status, matching cancellation's lock order. A later owner cancellation follows the existing rules and keeps the attendance record visible to admins.

Admins can open `/admin/check-in` from the navigation. **Scan QR code** uses the device camera on HTTPS or localhost and decodes frames in the browser. The scanner sends only the decoded Rangarang identifier to the lookup endpoint. Manual reference lookup is available without camera access. Either method requires a separate **Confirm check-in** action.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Compiles `src/` to `dist/` |
| `npm start` | Builds, then starts the API |
| `npm run db:migrate` | Applies pending migrations to the database in `.env` |
| `npm run db:migrate:test` | Applies pending migrations to the database in `.env.test` |
| `npm run admin:create -- --name <name> --email <email>` | Builds, then creates an admin, reading the password from `ADMIN_PASSWORD` |
| `npm test` | Runs both test stages |
| `npm run typecheck` | Type-checks the source and tests |
