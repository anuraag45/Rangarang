-- Up Migration
CREATE TABLE booking_check_ins (
  booking_id bigint PRIMARY KEY REFERENCES bookings (id) ON DELETE RESTRICT,
  checked_in_by bigint NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  checked_in_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Down Migration
DROP TABLE booking_check_ins;
