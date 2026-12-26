'use strict';
const { Pool } = require('pg');
const { setTimeout: sleep } = require('node:timers/promises');
const { selectSource } = require('./sources');
const { checkCollectionSchema } = require('./preflight');
const { reserve, finish, interrupt } = require('./attempts');
const { collect, saveSnapshots } = require('./snapshots');
const { SourceUnavailable } = require('./retry-after');
const lease = require('./lease');

const ERROR_CODES = new Set([
  'DISCOVERY_LINK', 'DISCOVERY_PDF', 'DISCOVERY_ROBOTS', 'DISCOVERY_CONFIG',
  'DISCOVERY_RESPONSE', 'DISCOVERY_NETWORK', 'DISCOVERY_TIMEOUT', 'DISCOVERY_SIZE', 'DISCOVERY_RATE_LIMIT'
]);
const busy = new WeakSet();

// Use a dedicated, idle PostgreSQL session. Advisory locks are reentrant on one
// session, so also reject two overlapping calls with the same checked-out client.
async function withSource(client, selected, signal, operation) {
  if (busy.has(client)) throw new Error('DISCOVERY_LOCKED');
  if (client.getTransactionStatus?.() !== 'I') throw new Error('DISCOVERY_SESSION');
  busy.add(client);
  const connection = new AbortController();
  const stop = () => connection.abort();
  client.on('error', stop);
  client.on('end', stop);
  let locked = false;
  try {
    await checkCollectionSchema(client);
    locked = await lease.tryAcquire(client, selected.lockId);
    if (!locked) throw new Error('DISCOVERY_LOCKED');
    return await operation(signal ? AbortSignal.any([signal, connection.signal]) : connection.signal);
  } finally {
    try {
      if (locked) await lease.release(client, selected.lockId);
    } finally {
      client.off('error', stop);
      client.off('end', stop);
      busy.delete(client);
    }
  }
}

async function runIfDue(client, selected, fetch, signal) {
  const { source } = selected;
  const attempt = await reserve(client, source);
  if (attempt.waitMs) return { status: 'waiting', waitMs: attempt.waitMs };
  if (signal.aborted) return interrupt(client, source, attempt.id);

  let batch;
  try {
    batch = await collect(selected, fetch ?? selected.fetch, signal);
  } catch (err) {
    if (signal.aborted) return interrupt(client, source, attempt.id);
    const unavailable = err instanceof SourceUnavailable ? err : null;
    const retry = selected.documentSource
      ? { retrySeconds: Math.max(86400, unavailable?.retrySeconds ?? 0), retryAt: unavailable?.retryAt }
      : unavailable;
    const code = ERROR_CODES.has(err?.message) ? err.message : 'DISCOVERY_ERROR';
    await finish(client, source, attempt.id, { code, retry });
    return { status: 'failed', code };
  }
  if (signal.aborted) return interrupt(client, source, attempt.id);
  const count = batch.rows.length;
  await finish(client, source, attempt.id, { count, responses: batch.responses },
    () => saveSnapshots(client, source, attempt.id, batch));
  return { status: 'ok', count };
}

async function runOnce(client, fetch, source, signal) {
  const selected = selectSource(source);
  return withSource(client, selected, signal, active => runIfDue(client, selected, fetch, active));
}

async function work({ client, signal, delay = sleep, log = console.log, source, fetch }) {
  const selected = selectSource(source);
  await withSource(client, selected, signal, async active => {
    while (!active.aborted) {
      const result = await runIfDue(client, selected, fetch, active);
      if (result.status === 'waiting') {
        try { await delay(result.waitMs, undefined, { signal: active }); }
        catch (err) { if (!active.aborted) throw err; }
      } else {
        log(result);
      }
    }
  });
}

async function main() {
  const selected = selectSource(process.env.DISCOVERY_SOURCE);
  if (!process.env.DATABASE_URL) throw new Error('DISCOVERY_CONFIG');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  let client;
  try {
    client = await pool.connect();
    const fetch = selected.documentSource
      ? options => selected.fetch({ ...options, archive: process.env.DISCOVERY_PDF_ARCHIVE })
      : selected.fetch;
    await work({ client, signal: controller.signal, source: selected.source, fetch, log: result => console.log(JSON.stringify(result)) });
  } finally {
    if (client) client.release(true);
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await pool.end();
  }
}
if (require.main === module) main().catch(() => {
  console.error('Discovery worker stopped; check database and configuration');
  process.exitCode = 1;
});
module.exports = { runOnce, work };
