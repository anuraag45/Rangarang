# rangarang-demo-backend interview practice

1. Which transaction prevents overselling the final seat?

   Read `src/bookings/postgres-booking.repository.ts`, `test/committed-data/booking-contention.test.ts`.

2. How do simultaneous scans avoid double admission?

   Read `src/check-ins/postgres-check-in.repository.ts`, `test/committed-data/check-in-contention.test.ts`.

3. What makes a ticket private?

   Read `test/integration/bookings.ticket.http.test.ts`, `src/bookings/postgres-booking.repository.ts`.

4. Which clock determines whether bookings have closed?

   Read `test/committed-data/booking-start-boundary.test.ts`, `src/bookings/postgres-booking.repository.ts`.

5. Why run committed-data cases separately?

   Read `test/support/test-database.ts`, `test/support/lock-waits.ts`, `package.json`.
