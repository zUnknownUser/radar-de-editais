'use strict';
const { readDiscovery } = require('./read');
const { transition } = require('./review');
const { checkCollectionSchema } = require('./preflight');

async function discoveryOptions(env, pool) {
  const flag = env.DISCOVERY_REVIEW_ENABLED;
  if (flag === undefined || flag === '0') return {};
  if (flag !== '1') throw new Error('DISCOVERY_CONFIG');
  await checkCollectionSchema(pool);
  await pool.query('SELECT id, source, fingerprint, request_id, actor, reason, from_state, to_state, occurred_at FROM discovery_review_events LIMIT 0');
  await pool.query(`SELECT source, fingerprint, id, review_event_id, opportunity_id, run_id, document_id,
    source_url, source_sha256, content_sha256, linked_at FROM discovery_editorial_links LIMIT 0`);
  await pool.query('SELECT source, fingerprint, attempt_id, state, run_id, error_code, updated_at FROM discovery_preparations LIMIT 0');
  return {
    discoveryRead: (args, source) => readDiscovery(pool, args, source),
    discoveryTransition: input => transition(pool, input)
  };
}

module.exports = { discoveryOptions };
