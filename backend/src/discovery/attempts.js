'use strict';

async function transaction(client, operation) {
  await client.query('BEGIN');
  try {
    const result = await operation();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // An uncertain COMMIT must never be followed by a compensating "failed" result.
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function interrupt(client, source, id) {
  await client.query(`UPDATE discovery_attempts SET state = 'interrupted',
      interruption_detected_at = clock_timestamp()
    WHERE source = $1 AND id = $2 AND state = 'started'`, [source, id]);
  return { status: 'stopped' };
}

// Requires an exclusive advisory lock on this session for the entire work loop.
// A previous 'started' row is orphaned only once the new session owns the lock.
async function reserve(client, source) {
  return transaction(client, async () => {
    const previous = (await client.query(`SELECT latest_attempt_id,
        GREATEST(0, CEIL(EXTRACT(EPOCH FROM
          (LEAST(next_attempt_at, now() + interval '24 hours') - now())) * 1000))::float8 AS wait_ms
      FROM discovery_source_status WHERE source = $1 FOR UPDATE`, [source])).rows[0];
    if (previous) {
      await interrupt(client, source, previous.latest_attempt_id);
      const ms = previous.wait_ms;
      if (!Number.isFinite(ms) || ms < 0) throw new Error('DISCOVERY_SCHEDULE');
      if (ms > 0) return { waitMs: Math.min(ms, 86400000) };
    }

    // Unknown network outcome: reserve the full success interval before any I/O.
    const result = await client.query(`WITH attempt AS (
        INSERT INTO discovery_attempts (source) VALUES ($1) RETURNING source, id, started_at
      )
      INSERT INTO discovery_source_status (source, latest_attempt_id, next_attempt_at)
      SELECT source, id, started_at + interval '24 hours' FROM attempt
      ON CONFLICT (source) DO UPDATE SET latest_attempt_id = EXCLUDED.latest_attempt_id,
        next_attempt_at = EXCLUDED.next_attempt_at
      RETURNING latest_attempt_id`, [source]);
    return { id: result.rows[0].latest_attempt_id };
  });
}

async function finish(client, source, id, { code = null, count = null, responses = null, retry }, save) {
  return transaction(client, async () => {
    if (save) await save();
    const result = await client.query(`WITH completed AS (
        UPDATE discovery_attempts SET
          state = CASE WHEN $3::text IS NULL THEN 'succeeded' ELSE 'failed' END,
          finished_at = clock_timestamp(), error_code = $3, snapshot_count = $4, responses = $5::jsonb
        WHERE source = $1 AND id = $2 AND state = 'started'
        RETURNING source, id, finished_at, error_code
      )
      UPDATE discovery_source_status s SET last_attempt_at = c.finished_at,
        next_attempt_at = CASE WHEN c.error_code IS NULL THEN c.finished_at + interval '24 hours'
          ELSE GREATEST(c.finished_at + interval '1 hour', c.finished_at + $6::float8 * interval '1 second',
            $7::timestamptz) END,
        last_success_at = CASE WHEN c.error_code IS NULL THEN c.finished_at ELSE s.last_success_at END,
        consecutive_failures = CASE WHEN c.error_code IS NULL THEN 0 ELSE LEAST(s.consecutive_failures, 99) + 1 END,
        last_error_code = c.error_code
      FROM completed c WHERE s.source = c.source AND s.latest_attempt_id = c.id`,
    [source, id, code, count, responses === null ? null : JSON.stringify(responses), retry?.retrySeconds, retry?.retryAt]);
    if (result.rowCount !== 1) throw new Error('DISCOVERY_ATTEMPT_LOST');
  });
}

module.exports = { reserve, finish, interrupt };
