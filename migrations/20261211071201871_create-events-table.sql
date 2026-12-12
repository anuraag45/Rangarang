-- Up Migration
CREATE TABLE events (
  id                 bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code               text        NOT NULL,
  name               text        NOT NULL,
  venue              text        NOT NULL,
  category           text        NOT NULL,
  starts_at          timestamptz NOT NULL,
  ticket_price_paise integer     NOT NULL,
  capacity           integer     NOT NULL,
  seats_available    integer     NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_code_key UNIQUE (code),
  CONSTRAINT events_text_fields_not_blank CHECK (
    btrim(code) <> '' AND btrim(name) <> '' AND btrim(venue) <> '' AND btrim(category) <> ''
  ),
  CONSTRAINT events_ticket_price_not_negative CHECK (ticket_price_paise >= 0),
  CONSTRAINT events_seats_within_capacity CHECK (seats_available >= 0 AND seats_available <= capacity)
);

-- Down Migration
DROP TABLE events;
