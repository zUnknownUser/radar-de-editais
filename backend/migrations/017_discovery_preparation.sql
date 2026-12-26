-- Preparation is internal; it never publishes an opportunity.
CREATE TABLE discovery_preparations (
  source text NOT NULL,
  fingerprint text NOT NULL,
  attempt_id bigint NOT NULL,
  state text NOT NULL CHECK (state IN ('complete', 'failed')),
  run_id uuid REFERENCES ingestion_runs(id),
  error_code text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (source, fingerprint),
  FOREIGN KEY (source, fingerprint) REFERENCES discovery_candidates(source, fingerprint),
  FOREIGN KEY (source, attempt_id) REFERENCES discovery_attempts(source, id),
  CHECK ((state = 'complete' AND run_id IS NOT NULL AND error_code IS NULL)
      OR (state = 'failed' AND run_id IS NULL AND error_code IS NOT NULL))
);

