-- last_attempt_at has always described a result, never a confirmed start.
-- Preserve legacy rows verbatim. Their actual start and response hashes are unknown.
CREATE TABLE discovery_attempts (
  source text NOT NULL,
  id bigint GENERATED ALWAYS AS IDENTITY,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'started' CHECK (state IN ('started','succeeded','failed','interrupted')),
  finished_at timestamptz,
  interruption_detected_at timestamptz,
  error_code text,
  snapshot_count integer CHECK (snapshot_count >= 0),
  responses jsonb CHECK (jsonb_typeof(responses) = 'array'),
  PRIMARY KEY (source, id),
  CHECK ((state IN ('succeeded','failed')) = (finished_at IS NOT NULL)),
  CHECK ((state = 'interrupted') = (interruption_detected_at IS NOT NULL)),
  CHECK ((state = 'failed') = (error_code IS NOT NULL)),
  CHECK ((state = 'succeeded') = (snapshot_count IS NOT NULL)),
  CHECK ((state = 'succeeded') = (responses IS NOT NULL))
);
CREATE UNIQUE INDEX discovery_one_started ON discovery_attempts(source) WHERE state = 'started';

ALTER TABLE discovery_source_status
  ALTER COLUMN last_attempt_at DROP NOT NULL,
  ADD COLUMN latest_attempt_id bigint,
  ADD COLUMN next_attempt_at timestamptz,
  ADD FOREIGN KEY (source, latest_attempt_id) REFERENCES discovery_attempts(source, id),
  ADD CHECK (last_attempt_at IS NOT NULL OR latest_attempt_id IS NOT NULL);
UPDATE discovery_source_status
SET next_attempt_at = last_attempt_at + CASE WHEN consecutive_failures > 0
  THEN interval '1 hour' ELSE interval '24 hours' END;
ALTER TABLE discovery_source_status ALTER COLUMN next_attempt_at SET NOT NULL;

-- Only new, committed observations may be attributed to a specific attempt.
ALTER TABLE discovery_candidates
  ADD COLUMN last_observed_attempt_id bigint,
  ADD FOREIGN KEY (source, last_observed_attempt_id) REFERENCES discovery_attempts(source, id);
ALTER TABLE discovery_query_observations
  ADD COLUMN last_observed_attempt_id bigint,
  ADD FOREIGN KEY (source, last_observed_attempt_id) REFERENCES discovery_attempts(source, id);
