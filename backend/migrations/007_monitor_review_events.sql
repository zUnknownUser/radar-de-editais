CREATE TABLE monitor_review_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  discovery_id uuid NOT NULL REFERENCES monitor_discoveries(id),
  request_id uuid NOT NULL,
  actor text NOT NULL CHECK (length(btrim(actor)) BETWEEN 1 AND 128),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  from_state text NOT NULL CHECK (from_state IN ('pending','reviewed','dismissed')),
  to_state text NOT NULL CHECK (to_state IN ('pending','reviewed','dismissed')),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (discovery_id, request_id),
  CHECK ((from_state = 'pending' AND to_state IN ('reviewed','dismissed')) OR
         (from_state IN ('reviewed','dismissed') AND to_state = 'pending'))
);
