'use strict';
const { randomUUID, createHash } = require('node:crypto');
const { sourceUrl, fetchPdf } = require('./fetch');
const { archivePdf } = require('./archive');
const { ingestPdf } = require('./ingest');
async function claim(pool) {
  const token = randomUUID();
  const result = await pool.query(`
    WITH due AS (
      SELECT id FROM monitored_sources
      WHERE enabled AND next_check_at <= now() AND (lease_until IS NULL OR lease_until < now())
      ORDER BY next_check_at, id FOR UPDATE SKIP LOCKED LIMIT 1
    )
    UPDATE monitored_sources s SET lease_token=$1, lease_until=now()+interval '5 minutes'
    FROM due WHERE s.id=due.id RETURNING s.*`, [token]);
  return result.rows[0] || null;
}
async function completeInTransaction(client, source, sha, runId) {
  // Lock first: evaluate expiry only after any lock wait.
  await client.query('SELECT id FROM monitored_sources WHERE id=$1 FOR UPDATE', [source.id]);
  const updated = await client.query(`
    UPDATE monitored_sources SET last_sha256=$3, last_checked_at=clock_timestamp(), consecutive_failures=0,
    last_error=NULL, next_check_at=clock_timestamp()+interval_seconds*interval '1 second', lease_token=NULL, lease_until=NULL
    WHERE id=$1 AND lease_token=$2 AND lease_until>clock_timestamp() AND enabled AND url=$4 AND allowed_host=$5 RETURNING id`,
    [source.id, source.lease_token, sha, source.url, source.allowed_host]);
  if (!updated.rowCount) return false;
  if (runId) {
    const discovery = await client.query(`
      INSERT INTO monitor_discoveries(source_id, sha256, run_id)
      SELECT s.id, $3, r.id FROM monitored_sources s JOIN ingestion_runs r ON r.url=s.url
      WHERE s.id=$1 AND r.id=$2 AND r.sha256=$3 AND r.status='complete'
      ON CONFLICT(source_id, sha256) DO UPDATE SET last_seen_at=clock_timestamp() RETURNING id`,
      [source.id, runId, sha]);
    if (discovery.rowCount !== 1) throw new Error('MONITOR_RUN_MISMATCH');
  }
  return true;
}
async function complete(pool, source, sha, runId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const owned = await completeInTransaction(client, source, sha, runId);
    await client.query(owned ? 'COMMIT' : 'ROLLBACK');
    return owned;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function fail(pool, source, error) {
  const code = /^[A-Z][A-Z0-9_]{1,63}$/.test(error?.message || '') ? error.message : 'MONITOR_FAILED';
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock first: evaluate expiry only after any lock wait.
    await client.query('SELECT id FROM monitored_sources WHERE id=$1 FOR UPDATE', [source.id]);
    const result = await client.query(`
      UPDATE monitored_sources SET consecutive_failures=LEAST(100, consecutive_failures+1),
        last_error=$3, next_check_at=clock_timestamp()+LEAST(86400, 300*power(2, LEAST(consecutive_failures,8)))*interval '1 second',
        lease_token=NULL, lease_until=NULL
      WHERE id=$1 AND lease_token=$2 AND lease_until>clock_timestamp() AND enabled AND url=$4 AND allowed_host=$5 RETURNING id`,
      [source.id, source.lease_token, code, source.url, source.allowed_host]);
    await client.query('COMMIT');
    return { owned: result.rowCount === 1, code };
  } catch (err) { await client.query('ROLLBACK'); throw err; }
  finally { client.release(); }
}

async function ownsLease(pool, source) {
  const result = await pool.query(
    `SELECT 1 FROM monitored_sources WHERE id=$1 AND lease_token=$2 AND lease_until>now()
      AND enabled AND url=$3 AND allowed_host=$4`,
    [source.id, source.lease_token, source.url, source.allowed_host]);
  return result.rowCount === 1;
}

async function runOne(pool, options) {
  const source = await claim(pool);
  if (!source) return { status: 'idle' };
  try {
    if (!(options.allowedHosts instanceof Set) || !options.allowedHosts.has(source.allowed_host)) throw new Error('MONITOR_HOST_DENIED');
    const url = sourceUrl(source.url, source.allowed_host);
    const bytes = await (options.fetch || fetchPdf)(url.href, source.allowed_host);
    if (!await ownsLease(pool, source)) return { status: 'lost', sourceId: source.id };
    const sha = createHash('sha256').update(bytes).digest('hex');
    if (sha !== source.last_sha256) {
      const archived = await (options.archive || archivePdf)(options.archiveDir, bytes);
      if (archived.sha256 !== sha) throw new Error('ARCHIVE_HASH_MISMATCH');
      if (!await ownsLease(pool, source)) return { status: 'lost', sourceId: source.id };
      await ingestPdf(pool, url.href, bytes, {
        recordFailure: false,
        beforeCommit: async (client, run) => {
          if (run.sha256 !== sha) throw new Error('ARCHIVE_HASH_MISMATCH');
          if (!run.runId) throw new Error('MONITOR_RUN_MISSING');
          if (!await completeInTransaction(client, source, sha, run.runId)) throw new Error('MONITOR_LEASE_LOST');
        }
      });
      return { status: 'changed', sourceId: source.id };
    }
    const owned = await complete(pool, source, sha, null);
    return { status: owned ? 'unchanged' : 'lost', sourceId: source.id };
  } catch (error) {
    const result = await fail(pool, source, error);
    return { status: result.owned ? 'failed' : 'lost', sourceId: source.id, error: result.code };
  }
}
module.exports = { claim, complete, fail, runOne };
