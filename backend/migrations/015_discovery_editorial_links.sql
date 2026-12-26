-- One operator assertion about two exact snapshots. Subsequent triage or
-- editorial changes do not reinterpret it as a link to the current version.
ALTER TABLE discovery_review_events
  ADD CONSTRAINT discovery_review_event_candidate UNIQUE (source, fingerprint, id);

CREATE TABLE discovery_editorial_links (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL,
  fingerprint text NOT NULL,
  review_event_id bigint NOT NULL,
  opportunity_id uuid NOT NULL REFERENCES opportunities(id),
  run_id uuid NOT NULL REFERENCES ingestion_runs(id),
  document_id uuid NOT NULL REFERENCES source_documents(id),
  source_url text NOT NULL CHECK (source_url ~ '^https://' AND length(source_url) <= 4096),
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  request_id uuid NOT NULL,
  actor text NOT NULL CHECK (length(btrim(actor)) BETWEEN 1 AND 128),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (source, fingerprint, review_event_id)
    REFERENCES discovery_review_events(source, fingerprint, id),
  UNIQUE (source, fingerprint, request_id),
  UNIQUE (review_event_id, opportunity_id, content_sha256)
);

CREATE INDEX discovery_editorial_links_candidate
  ON discovery_editorial_links (source, fingerprint, id DESC);
