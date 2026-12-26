-- Keep 017's projection and its unique key compatible with the preparation worker.
-- Preserve the exact earlier binding on rollover, even if the new archive check fails.
CREATE TABLE discovery_preparation_history (LIKE discovery_preparations INCLUDING CONSTRAINTS,
  PRIMARY KEY (source, fingerprint, attempt_id),
  FOREIGN KEY (source, attempt_id) REFERENCES discovery_attempts(source, id),
  FOREIGN KEY (run_id) REFERENCES ingestion_runs(id));
CREATE FUNCTION keep_previous_preparation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.attempt_id < OLD.attempt_id THEN RAISE EXCEPTION 'obsolete preparation'; END IF;
  INSERT INTO discovery_preparation_history SELECT OLD.*;
  RETURN NEW;
END $$;
CREATE TRIGGER preparation_rollover BEFORE UPDATE ON discovery_preparations
  FOR EACH ROW WHEN (OLD.attempt_id <> NEW.attempt_id) EXECUTE FUNCTION keep_previous_preparation();

-- A job belongs to one authenticated session owner. Searches never create opportunities.
CREATE TABLE interest_searches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uid text NOT NULL CHECK (length(uid) BETWEEN 1 AND 128),
  term text NOT NULL CHECK (length(term) BETWEEN 2 AND 100),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','complete','partial','failed')),
  sources_total int NOT NULL CHECK (sources_total > 0),
  sources_checked int NOT NULL DEFAULT 0 CHECK (sources_checked BETWEEN 0 AND sources_total),
  sources_cached int NOT NULL DEFAULT 0 CHECK (sources_cached BETWEEN 0 AND sources_checked),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  CHECK ((state IN ('queued','running')) = (finished_at IS NULL))
);
CREATE INDEX interest_owner ON interest_searches(uid,created_at DESC);
CREATE INDEX interest_queue ON interest_searches(created_at);
CREATE UNIQUE INDEX interest_one_active ON interest_searches(uid,term) WHERE finished_at IS NULL;

CREATE TABLE interest_documents (
  search_id uuid NOT NULL REFERENCES interest_searches(id) ON DELETE CASCADE,
  source text NOT NULL,
  fingerprint text NOT NULL,
  attempt_id bigint NOT NULL,
  run_id uuid NOT NULL REFERENCES ingestion_runs(id),
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence)='array' AND jsonb_array_length(evidence)>0),
  PRIMARY KEY (search_id, source, fingerprint),
  FOREIGN KEY (source, fingerprint) REFERENCES discovery_candidates(source, fingerprint),
  FOREIGN KEY (source, attempt_id) REFERENCES discovery_attempts(source, id)
);

CREATE TABLE interest_worker (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  heartbeat_at timestamptz NOT NULL
);
