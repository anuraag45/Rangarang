-- Up Migration
CREATE TABLE event_waitlist (
  user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  event_id bigint NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, event_id)
);
CREATE INDEX event_waitlist_event_id_idx ON event_waitlist (event_id);

-- Down Migration
DROP TABLE event_waitlist;
