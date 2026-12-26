-- Candidate snapshots are internal and never published automatically.
CREATE TABLE discovery_candidates (
  source text NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  review_state text NOT NULL DEFAULT 'pending' CHECK (review_state IN ('pending', 'reviewed', 'dismissed')),
  PRIMARY KEY (source, fingerprint)
);
CREATE INDEX discovery_candidates_pending ON discovery_candidates (first_seen_at) WHERE review_state = 'pending';
CREATE TABLE discovery_source_status (
  source text PRIMARY KEY,
  last_attempt_at timestamptz NOT NULL,
  last_success_at timestamptz,
  consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  last_error_code text
);

