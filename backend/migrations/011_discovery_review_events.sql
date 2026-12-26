-- Internal triage audit; a reviewed snapshot is not a published edital.
CREATE TABLE discovery_review_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL,
  fingerprint text NOT NULL,
  request_id uuid NOT NULL,
  actor text NOT NULL CHECK (length(btrim(actor)) BETWEEN 1 AND 128),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  from_state text NOT NULL CHECK (from_state IN ('pending', 'reviewed', 'dismissed')),
  to_state text NOT NULL CHECK (to_state IN ('pending', 'reviewed', 'dismissed')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (source, fingerprint) REFERENCES discovery_candidates(source, fingerprint),
  UNIQUE (source, fingerprint, request_id),
  CHECK ((from_state = 'pending' AND to_state IN ('reviewed', 'dismissed')) OR
         (from_state IN ('reviewed', 'dismissed') AND to_state = 'pending'))
);

