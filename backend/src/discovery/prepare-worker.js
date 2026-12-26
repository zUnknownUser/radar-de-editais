'use strict';

const { Pool } = require('pg');
const { isAbsolute } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { selectSource } = require('./sources');
const { prepareCandidate } = require('./prepare');

async function nextCandidate(db, source) {
  const result = await db.query(`
    SELECT c.fingerprint, c.last_observed_attempt_id::text AS attempt_id
    FROM discovery_candidates c
    JOIN discovery_attempts a ON (a.source,a.id)=(c.source,c.last_observed_attempt_id)
    JOIN discovery_source_status s ON s.source=c.source
    LEFT JOIN discovery_preparations p ON (p.source,p.fingerprint)=(c.source,c.fingerprint)
    WHERE c.source=$1 AND c.review_state <> 'dismissed'
      AND a.state='succeeded' AND s.last_success_at=a.finished_at
      AND (p.source IS NULL OR p.attempt_id <> c.last_observed_attempt_id
        OR (p.state='failed' AND p.updated_at < now() - interval '6 hours'))
    ORDER BY c.first_seen_at, c.fingerprint LIMIT 1`, [source]);
  return result.rows[0] || null;
}

async function recordFailure(db, source, item) {
  await db.query(`
    INSERT INTO discovery_preparations(source,fingerprint,attempt_id,state,run_id,error_code)
    SELECT source,fingerprint,last_observed_attempt_id,'failed',NULL,'PREPARATION_FAILED'
    FROM discovery_candidates
    WHERE source=$1 AND fingerprint=$2 AND last_observed_attempt_id=$3 AND review_state <> 'dismissed'
    ON CONFLICT (source,fingerprint) DO UPDATE SET attempt_id=EXCLUDED.attempt_id,
      state='failed',run_id=NULL,error_code=EXCLUDED.error_code,updated_at=clock_timestamp()
    WHERE discovery_preparations.attempt_id < EXCLUDED.attempt_id
       OR (discovery_preparations.attempt_id = EXCLUDED.attempt_id AND discovery_preparations.state <> 'complete')`, [source, item.fingerprint, item.attempt_id]);
}

async function work(pool, selected, archive, signal) {
  while (!signal.aborted) {
    const item = await nextCandidate(pool, selected.source);
    if (!item) {
      try { await delay(60000, undefined, { signal }); }
      catch (error) { if (!signal.aborted) throw error; }
      continue;
    }
    try {
      await prepareCandidate(pool, selected.source, item.fingerprint, archive, signal);
      console.log(JSON.stringify({ source: selected.source, fingerprint: item.fingerprint, state: 'complete' }));
    } catch (error) {
      if (signal.aborted) break;
      if (typeof error.code === 'string' && /^[0-9A-Z]{5}$/.test(error.code)) throw error;
      await recordFailure(pool, selected.source, item);
      console.error(JSON.stringify({ source: selected.source, fingerprint: item.fingerprint, state: 'failed' }));
    }
  }
}

async function main() {
  const source = process.env.DISCOVERY_SOURCE;
  const archive = process.env.DISCOVERY_PDF_ARCHIVE;
  if (!process.env.DATABASE_URL || !source || typeof archive !== 'string' || !isAbsolute(archive))
    throw new Error('PREPARATION_CONFIG');
  const selected = selectSource(source);
  if (!selected.documentSource) throw new Error('PREPARATION_CONFIG');
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, connectionTimeoutMillis: 5000 });
  const lock = await pool.connect();
  let lost = false;
  lock.on('error', () => { lost = true; process.exitCode = 1; controller.abort(); });
  try {
    await lock.query('SELECT 1 FROM discovery_preparations LIMIT 0');
    const acquired = await lock.query('SELECT pg_try_advisory_lock($1,$2) AS ok', [545935, selected.lockId]);
    if (!acquired.rows[0].ok) throw new Error('PREPARATION_LOCK');
    await work(pool, selected, archive, controller.signal);
  } finally {
    if (!lost) await lock.query('SELECT pg_advisory_unlock($1,$2)', [545935, selected.lockId]).catch(() => {});
    lock.release(lost);
    await pool.end();
  }
}

if (require.main === module) main().catch(() => { console.error('PREPARATION_WORKER_FAILED'); process.exitCode = 1; });
module.exports = { nextCandidate, recordFailure, work };

