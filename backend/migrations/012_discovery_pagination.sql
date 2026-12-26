CREATE INDEX discovery_candidates_page ON discovery_candidates (source, review_state, first_seen_at DESC, fingerprint DESC);
DROP INDEX discovery_candidates_pending;
