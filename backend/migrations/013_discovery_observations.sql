-- Query appearance is evidence, not edital identity or current availability.
CREATE TABLE discovery_query_observations (
  source text NOT NULL,
  fingerprint text NOT NULL,
  query_year integer NOT NULL CHECK (query_year BETWEEN 1900 AND 2100),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, fingerprint, query_year),
  FOREIGN KEY (source, fingerprint) REFERENCES discovery_candidates(source, fingerprint) ON DELETE CASCADE
);
