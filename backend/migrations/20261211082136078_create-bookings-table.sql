-- Up Migration
CREATE TABLE bookings (
  id                bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id           bigint      NOT NULL,
  event_id          bigint      NOT NULL,
  tickets           integer     NOT NULL,
  -- Copied from the event at booking time, so later price changes never alter history.
  unit_price_paise  integer     NOT NULL,
  -- integer x integer always fits in bigint, so the total can never overflow.
  total_price_paise bigint      NOT NULL,
  booked_at         timestamptz NOT NULL DEFAULT now(),
  status            text        NOT NULL DEFAULT 'confirmed',
  cancelled_at      timestamptz,
  CONSTRAINT bookings_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT bookings_event_id_fkey
    FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE RESTRICT,
  CONSTRAINT bookings_tickets_positive CHECK (tickets > 0),
  CONSTRAINT bookings_unit_price_not_negative CHECK (unit_price_paise >= 0),
  CONSTRAINT bookings_total_matches_price CHECK (total_price_paise = unit_price_paise::bigint * tickets),
  CONSTRAINT bookings_status_valid CHECK (status IN ('confirmed', 'cancelled')),
  CONSTRAINT bookings_cancelled_at_matches_status
    CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);

-- "My bookings", newest first.
CREATE INDEX bookings_user_id_booked_at_idx ON bookings (user_id, booked_at DESC);
-- Foreign-key checks when an event is deleted, and per-event lookups.
CREATE INDEX bookings_event_id_idx ON bookings (event_id);

-- Down Migration
DROP TABLE bookings;
