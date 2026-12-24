'use strict';
const { sourceUrl } = require('../ingestion/fetch');
function validate(raw, host, interval) {
  if (typeof raw !== 'string' || typeof host !== 'string' || host !== host.toLowerCase()) throw new Error('SOURCE_URL');
  if (raw !== raw.trim() || /[\x00-\x1f\x7f?#]/.test(raw)) throw new Error('SOURCE_URL');
  const url = sourceUrl(raw, host);
  if (!Number.isInteger(interval) || interval < 300 || interval > 604800) throw new Error('SOURCE_INTERVAL');
  return { url: url.href, host };
}
async function register(pool, raw, host, interval) {
  const source = validate(raw, host, interval);
  const result = await pool.query('INSERT INTO monitored_sources(url, allowed_host, interval_seconds, enabled) VALUES($1,$2,$3,false) RETURNING id,url,allowed_host,interval_seconds,enabled', [source.url, source.host, interval]);
  return result.rows[0];
}
async function setEnabled(pool, id, enabled) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || typeof enabled !== 'boolean') throw new Error('SOURCE_STATE');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT * FROM monitored_sources WHERE id=$1 FOR UPDATE', [id]);
    if (!found.rows.length) throw new Error('SOURCE_NOT_FOUND');
    const source = found.rows[0];
    if (enabled) validate(source.url, source.allowed_host, source.interval_seconds);
    const result = await client.query('UPDATE monitored_sources SET enabled=$2, lease_token=NULL, lease_until=NULL, next_check_at=CASE WHEN $2 THEN clock_timestamp() ELSE next_check_at END WHERE id=$1 RETURNING id,url,allowed_host,interval_seconds,enabled,next_check_at', [id, enabled]);
    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
module.exports = { validate, register, setEnabled };
