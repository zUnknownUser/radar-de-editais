'use strict';
const { Pool } = require('pg');
const { setTimeout: delay } = require('node:timers/promises');
const { isAbsolute } = require('node:path');
const { lstat } = require('node:fs/promises');
const { runOnce } = require('../discovery/worker');
const { selectSource } = require('../discovery/sources');
const { checkCollectionSchema } = require('../discovery/preflight');
const { prepareCandidate } = require('../discovery/prepare');
const { recordFailure } = require('../discovery/prepare-worker');
const { searchStore } = require('./store');
const { renew } = require('./renew');
const { expiration, providers, candidates, matchDocument } = require('./documents');

async function options(env) {
  const refresh = new Set(env.SEARCH_REFRESH_SOURCES?.split(',') ?? []);
  const archive = env.DISCOVERY_PDF_ARCHIVE;
  for (const name of refresh) if (!providers.has(name)) throw new Error('SEARCH_SOURCE');
  if (refresh.size && !archive) throw new Error('SEARCH_ARCHIVE');
  if (archive !== undefined && (!isAbsolute(archive) || !(await lstat(archive)).isDirectory()))
    throw new Error('SEARCH_ARCHIVE');
  return { refresh, archive };
}

async function refreshSource(pool, selected, config, signal) {
  if (!config.refresh.has(selected.source)) return false;
  const client = await pool.connect();
  try {
    const fetch = opts => selected.fetch({ ...opts, archive: config.archive, ...config.transport });
    const result = await runOnce(client, fetch, selected.source, signal);
    return result.status === 'ok';
  } catch (error) {
    // A scheduled collector holds its lock even while sleeping. Never bypass it.
    if (error.message === 'DISCOVERY_LOCKED') return false;
    throw error;
  } finally { client.release(true); }
}

async function prepare(pool, source, item, archive, signal) {
  if (item.state === 'complete') return true;
  if (!archive || (item.state === 'failed' && item.recently_prepared)) return false;
  const key = selectSource(source).lockId;
  const lock = await pool.connect();
  try {
    const acquired = await lock.query('SELECT pg_try_advisory_lock(545935,$1) AS ok', [key]);
    if (!acquired.rows[0].ok) return false;
    try {
      await prepareCandidate(pool, source, item.fingerprint, archive, signal);
      return true;
    } catch (error) {
      signal.throwIfAborted();
      if (error.code && /^[0-9A-Z]{5}$/.test(error.code)) throw error;
      await recordFailure(pool, source, item);
      return false;
    }
  } finally { lock.release(true); }
}

async function searchSource(pool, source, term, config, signal) {
  const selected = selectSource(source);
  signal.throwIfAborted();
  const refreshed = await refreshSource(pool, selected, config, signal);
  signal.throwIfAborted();
  const current = await pool.query(`SELECT s.last_success_at + interval '24 hours' AS valid_until,
      a.responses->1 AS index_receipt FROM discovery_source_status s
    JOIN discovery_attempts a ON a.id=s.latest_attempt_id AND a.source=s.source
    WHERE s.source=$1 AND a.state='succeeded' AND a.finished_at=s.last_success_at
      AND s.last_success_at BETWEEN now() - interval '24 hours' AND now()`, [source]);
  if (!current.rowCount) return null;
  const matches = [];
  const index = current.rows[0].index_receipt;
  let partial = index?.rejected_covers > 0 || index?.rejected_cards > 0;
  for (const item of await candidates(pool, source, term)) {
    signal.throwIfAborted();
    if (!await prepare(pool, source, item, config.archive, signal)) { partial = true; continue; }
    const match = await matchDocument(pool, source, item);
    if (match) matches.push(match);
    else partial = true;
  }
  return { validUntil: current.rows[0].valid_until, cached: !refreshed, matches, partial };
}

async function finish(db, job, results) {
  const checked = results.filter(Boolean);
  const cached = checked.filter(result => result.cached).length;
  const partial = checked.length !== job.sources_total || checked.some(result => result.partial);
  const state = !checked.length ? 'failed' : partial ? 'partial' : 'complete';
  const validUntil = checked.length ? new Date(Math.min(...checked.map(r => r.validUntil.getTime()))) : null;
  const documents = checked.flatMap(result => result.matches);
  // An interrupted batch never leaves a partly delivered result. The lock
  // holder owns the only connection allowed to commit this search.
  // Back off the saved interest, never the per-host clock. An older job
  // finishing after a change of interest cannot delay the new term.
  await db.query(`WITH retry AS (
      UPDATE saved_interests i SET retry_step=CASE WHEN $2='complete' THEN 0 ELSE LEAST(4, i.retry_step+1) END
      FROM interest_searches q WHERE q.id=$1 AND q.id=i.last_search_id AND q.uid=i.uid AND q.term=i.term
        AND q.state='running' RETURNING i.retry_step
    ), updated AS (
      UPDATE interest_searches SET state=$2, sources_checked=$3, sources_cached=$4, finished_at=now(),
        valid_until=LEAST($6::timestamptz, CASE WHEN $2 IN ('partial','failed') THEN
          now() + CASE COALESCE((SELECT retry_step FROM retry),1)
            WHEN 1 THEN interval '15 minutes' WHEN 2 THEN interval '1 hour'
            WHEN 3 THEN interval '3 hours' ELSE interval '6 hours' END END)
      WHERE id=$1 AND state='running' RETURNING id
    ) INSERT INTO interest_documents(search_id,source,fingerprint,attempt_id,run_id,evidence)
      SELECT updated.id, x.* FROM updated CROSS JOIN jsonb_to_recordset($5::jsonb)
        AS x(source text, fingerprint text, attempt_id bigint, run_id uuid, evidence jsonb)`,
  [job.id, state, checked.length, cached, JSON.stringify(documents), validUntil]);
}

// One dedicated advisory-locked session. A new owner resumes unfinished work
// before accepting the next request. The underlying source cooldown survives it.
async function processNext(db, pool, config, signal) {
  const { rows: [job] } = await db.query(`UPDATE interest_searches SET state='running', sources_total=$1
    WHERE id=(SELECT id FROM interest_searches WHERE finished_at IS NULL AND ${expiration} > now()
      ORDER BY created_at,id LIMIT 1)
    RETURNING id,term,sources_total`, [providers.size]);
  if (!job) return false;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(16 * 60 * 1000)]);
  const results = await Promise.all([...providers.keys()].map(async source => {
    try { return await searchSource(pool, source, job.term, config, deadline); }
    catch { return null; } // One inaccessible host must not hide another host's documents.
  }));
  if (signal.aborted) return false;
  await finish(db, job, results);
  return true;
}

async function heartbeat(db) {
  await db.query(`INSERT INTO interest_worker(heartbeat_at) VALUES(clock_timestamp())
    ON CONFLICT(singleton) DO UPDATE SET heartbeat_at=EXCLUDED.heartbeat_at`);
}

async function work(pool, config, signal) {
  const db = await pool.connect();
  const lost = new AbortController();
  const stop = () => lost.abort();
  db.on('error', stop);
  db.on('end', stop);
  let locked = false, timer;
  const active = AbortSignal.any([signal, lost.signal]);
  try {
    await checkCollectionSchema(db);
    await searchStore(db).ready();
    const result = await db.query('SELECT pg_try_advisory_lock(19019,1) AS ok');
    locked = result.rows[0].ok;
    if (!locked) throw new Error('SEARCH_BUSY');
    await heartbeat(db);
    timer = setInterval(() => heartbeat(db).catch(stop), 10000);
    let nextRenewal = 0;
    while (!active.aborted) {
      if (Date.now() >= nextRenewal) {
        await renew(db);
        nextRenewal = Date.now() + 60000;
      }
      if (!await processNext(db, pool, config, active)) {
        try { await delay(1000, undefined, { signal: active }); }
        catch (err) { if (!active.aborted) throw err; }
      }
    }
    if (lost.signal.aborted) throw new Error('SEARCH_SESSION');
  } finally {
    clearInterval(timer);
    if (locked) await db.query('DELETE FROM interest_worker').catch(() => {});
    db.off('error', stop);
    db.off('end', stop);
    db.release(true);
  }
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('SEARCH_CONFIG');
  const config = await options(process.env);
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: providers.size * 2 + 2, connectionTimeoutMillis: 5000 });
  pool.on('error', stop);
  try { await work(pool, config, controller.signal); }
  finally { await pool.end(); }
}

if (require.main === module) main().catch(() => {
  console.error('SEARCH_WORKER_FAILED');
  process.exitCode = 1;
});
module.exports = { work, options };
