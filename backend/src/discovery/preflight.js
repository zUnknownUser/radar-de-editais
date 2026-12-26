'use strict';

// Shared by the worker and the opt-in API. No network collection before these reads.
async function checkCollectionSchema(db) {
  await db.query('SELECT source, fingerprint, payload, first_seen_at, last_seen_at, review_state, last_observed_attempt_id FROM discovery_candidates LIMIT 0');
  await db.query('SELECT source, last_attempt_at, last_success_at, consecutive_failures, last_error_code, latest_attempt_id, next_attempt_at FROM discovery_source_status LIMIT 0');
  await db.query('SELECT source, id, started_at, state, finished_at, interruption_detected_at, error_code, snapshot_count, responses FROM discovery_attempts LIMIT 0');
  await db.query('SELECT source, fingerprint, query_year, first_seen_at, last_seen_at, last_observed_attempt_id FROM discovery_query_observations LIMIT 0');
}

module.exports = { checkCollectionSchema };
