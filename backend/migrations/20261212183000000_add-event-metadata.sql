-- Up Migration
ALTER TABLE events
  ADD COLUMN description text,
  ADD COLUMN ends_at timestamptz,
  ADD COLUMN accessibility_info text,
  ADD CONSTRAINT events_end_after_start CHECK (ends_at > starts_at);

-- Down Migration
ALTER TABLE events
  DROP CONSTRAINT events_end_after_start,
  DROP COLUMN accessibility_info,
  DROP COLUMN ends_at,
  DROP COLUMN description;
