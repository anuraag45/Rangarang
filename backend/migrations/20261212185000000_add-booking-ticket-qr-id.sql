-- Up Migration
ALTER TABLE bookings ADD COLUMN ticket_qr_id uuid;
CREATE UNIQUE INDEX bookings_ticket_qr_id_key ON bookings (ticket_qr_id)
  WHERE ticket_qr_id IS NOT NULL;

-- Down Migration
DROP INDEX bookings_ticket_qr_id_key;
ALTER TABLE bookings DROP COLUMN ticket_qr_id;
