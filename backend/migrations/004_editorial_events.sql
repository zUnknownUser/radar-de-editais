CREATE TABLE editorial_events (
id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
opportunity_id uuid NOT NULL REFERENCES opportunities(id),
actor text NOT NULL CHECK (length(trim(actor)) BETWEEN 1 AND 200),
from_status text NOT NULL CHECK (from_status IN ('draft','reviewed','published')),
to_status text NOT NULL CHECK (to_status IN ('draft','reviewed','published')),
content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
occurred_at timestamptz NOT NULL DEFAULT now(),
CHECK (from_status <> to_status)
);
