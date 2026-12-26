'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const { isolated, makeDue, migrate } = require('./fixtures/discovery-postgres');
const { work, runOnce } = require('../src/discovery/worker');
const { readDiscovery } = require('../src/discovery/read');
const { discoveryOptions } = require('../src/discovery/server-options');
const { finish } = require('../src/discovery/attempts');
const olimpia = require('../src/discovery/olimpia');
const iguape = require('../src/discovery/iguape');
const { selectSource } = require('../src/discovery/sources');

const dbTest = { skip: !process.env.TEST_DATABASE_URL, timeout: 20000 };
const status = async (pool, source) => (await readDiscovery(pool, ['status'], source)).status;
const rows = olimpia.parseSnapshot('[{"titulo":"Teste"}]');
const enabled = { DISCOVERY_REVIEW_ENABLED: '1' };

test('preflight fails before collection; 014 backfills prior outcomes without inventing starts', dbTest, async t => {
  const { pool } = await isolated(t, 13);
  const client = await pool.connect();
  let requests = 0;
  const fetch = async () => { requests++; return rows; };
  try {
    await client.query(`INSERT INTO discovery_source_status
      (source, last_attempt_at, last_success_at, consecutive_failures, last_error_code)
      VALUES ($1, now(), now(), 0, NULL), ($2, now(), now() - interval '2 days', 3, 'DISCOVERY_TIMEOUT')`,
    [olimpia.SOURCE, iguape.SOURCE]);
    await assert.rejects(discoveryOptions(enabled, pool), { code: '42703' });
    for (const source of [olimpia.SOURCE, iguape.SOURCE])
      await assert.rejects(runOnce(client, fetch, source), { code: '42703' });
    await migrate(client, 14, 14);
    await assert.rejects(discoveryOptions(enabled, pool), { code: '42P01' });
    const states = (await client.query(`SELECT source, latest_attempt_id, consecutive_failures, last_error_code,
      EXTRACT(EPOCH FROM (next_attempt_at - last_attempt_at))::int AS seconds,
      EXTRACT(EPOCH FROM (last_attempt_at - last_success_at))::int AS age
      FROM discovery_source_status ORDER BY source`)).rows;
    assert.deepEqual(states, [
      { source: iguape.SOURCE, latest_attempt_id: null, consecutive_failures: 3, last_error_code: 'DISCOVERY_TIMEOUT', seconds: 3600, age: 172800 },
      { source: olimpia.SOURCE, latest_attempt_id: null, consecutive_failures: 0, last_error_code: null, seconds: 86400, age: 0 }
    ]);
    for (const source of [olimpia.SOURCE, iguape.SOURCE]) {
      assert.equal((await runOnce(client, fetch, source)).status, 'waiting');
      assert.equal((await status(pool, source)).latest_attempt, null);
    }
    assert.equal(requests, 0);
    await migrate(client, 15);
    await discoveryOptions(enabled, pool);
    await client.query('ALTER TABLE discovery_query_observations RENAME TO missing');
    await assert.rejects(runOnce(client, fetch, iguape.SOURCE), { code: '42P01' });
    assert.equal(requests, 0);
  } finally { client.release(true); }
});

async function crash(schema, stage) {
  const child = fork(join(__dirname, 'fixtures/discovery-crash.js'), [schema, stage], {
    env: { TEST_DATABASE_URL: process.env.TEST_DATABASE_URL }, silent: true
  });
  const exited = once(child, 'exit');
  try {
    const [message] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(5000) }),
      exited.then(() => { throw new Error('child exited before ' + stage); })
    ]);
    assert.deepEqual(message, { stage, requests: ['before-reserve-commit', 'before-fetch'].includes(stage) ? 0 : 1 });
  } finally {
    child.kill('SIGKILL');
    await exited;
  }
}

for (const stage of ['before-reserve-commit', 'before-fetch', 'during-fetch', 'after-fetch',
  'before-result-commit', 'after-result-commit']) {
  test('restart after process loss at ' + stage, dbTest, async t => {
    const { pool, schema } = await isolated(t);
    await crash(schema, stage);
    const db = await pool.connect();
    try {
      // Wait for PostgreSQL to notice the closed socket and release the old session lock.
      await db.query("SET lock_timeout = '3s'");
      const lockId = selectSource().lockId;
      await db.query('SELECT pg_advisory_lock(19017,$1)', [lockId]);
      await db.query('SELECT pg_advisory_unlock(19017,$1)', [lockId]);
      let requests = 0;
      const fetch = async () => { requests++; return rows; };
      const prior = await status(pool);
      if (stage === 'before-reserve-commit') {
        assert.equal(prior, null);
        assert.equal((await runOnce(db, fetch)).status, 'ok');
        assert.equal(requests, 1);
        return;
      }
      const committed = stage === 'after-result-commit';
      assert.equal(prior.latest_attempt.state, committed ? 'succeeded' : 'started');
      assert.equal(prior.last_attempt_at, prior.latest_attempt.finished_at);
      assert.equal(prior.last_success_at, prior.last_attempt_at);
      const controller = new AbortController();
      let waited;
      await work({ client: db, signal: controller.signal, fetch,
        delay: async ms => { waited = ms; controller.abort(); },
        log: () => controller.abort() });
      assert.equal(requests, 0);
      assert.ok(waited > 86300000 && waited <= 86400000);
      const recovered = await status(pool);
      assert.equal(recovered.latest_attempt.id, prior.latest_attempt.id);
      assert.equal(recovered.latest_attempt.state, committed ? 'succeeded' : 'interrupted');
      assert.equal(recovered.next_attempt_at, prior.next_attempt_at);
      assert.equal(recovered.consecutive_failures, 0);
      assert.equal(recovered.last_error_code, null);
      assert.equal((await pool.query('SELECT * FROM discovery_candidates')).rowCount, committed ? 1 : 0);
      if (committed) {
        assert.ok(recovered.last_success_at);
        assert.equal(recovered.latest_attempt.responses.length, 1);
      } else {
        assert.ok(recovered.latest_attempt.interruption_detected_at);
        assert.equal(recovered.latest_attempt.finished_at, null);
        assert.equal(recovered.last_attempt_at, null);
        assert.equal(recovered.last_success_at, null);
        assert.equal(recovered.latest_attempt.responses, null);
      }
      assert.equal((await runOnce(db, fetch)).status, 'waiting');
      assert.deepEqual(await status(pool), recovered);
      await makeDue(db);
      assert.equal((await runOnce(db, fetch)).status, 'ok');
      assert.equal(requests, 1);
      assert.equal((await pool.query('SELECT id FROM discovery_attempts')).rowCount, 2);
      await assert.rejects(finish(db, olimpia.SOURCE, prior.latest_attempt.id, { code: 'DISCOVERY_ERROR' }), /ATTEMPT_LOST/);
      assert.equal((await status(pool)).latest_attempt.state, 'succeeded');
    } finally { db.release(true); }
  });
}

test('session lock prevents both same-client and rival fetches; started is visible without an open transaction', dbTest, async t => {
  const { pool } = await isolated(t);
  const a = await pool.connect(), b = await pool.connect();
  const unexpected = async () => { throw new Error('unexpected fetch'); };
  try {
    await assert.rejects(runOnce(pool, unexpected), /SESSION/);
    await a.query('BEGIN');
    await assert.rejects(runOnce(a, unexpected), /SESSION/);
    await a.query('ROLLBACK');
    let started;
    const result = await runOnce(a, async () => {
      started = await status(pool);
      await assert.rejects(runOnce(a, unexpected), /LOCKED/);
      await assert.rejects(runOnce(b, unexpected), /LOCKED/);
      assert.equal(a.getTransactionStatus(), 'I');
      assert.equal((await b.query('SELECT * FROM discovery_source_status FOR UPDATE NOWAIT')).rowCount, 1);
      assert.equal((await runOnce(b, async () => [], iguape.SOURCE)).status, 'ok');
      return rows;
    });
    assert.equal(result.status, 'ok');
    assert.equal(started.latest_attempt.state, 'started');
    assert.equal(started.last_success_at, null);
    assert.equal(started.last_attempt_at, null);
    assert.equal(Date.parse(started.next_attempt_at) - Date.parse(started.latest_attempt.started_at), 86400000);
    const success = await status(pool);
    assert.equal(success.latest_attempt.state, 'succeeded');
    assert.equal(Date.parse(success.next_attempt_at) - Date.parse(success.last_attempt_at), 86400000);
    await makeDue(pool);
    const failed = await runOnce(b, async () => { throw new Error('secret'); });
    assert.deepEqual(failed, { status: 'failed', code: 'DISCOVERY_ERROR' });
    const previous = await status(pool);
    assert.equal(previous.last_success_at, success.last_success_at);
    assert.equal(previous.latest_attempt.state, 'failed');
    assert.equal(previous.consecutive_failures, 1);
    assert.equal(Date.parse(previous.next_attempt_at) - Date.parse(previous.last_attempt_at), 3600000);
    const waiting = await runOnce(a, unexpected);
    assert.ok(waiting.waitMs > 3500000 && waiting.waitMs <= 3600000);
    await makeDue(pool);
    await assert.rejects(runOnce(a, async () => [{ fingerprint: 'bad', payload: {} }]), { code: '23514' });
    assert.equal((await runOnce(b, unexpected)).status, 'waiting');
    const interrupted = await status(pool);
    assert.equal(interrupted.latest_attempt.state, 'interrupted');
    for (const key of ['last_success_at', 'last_attempt_at', 'consecutive_failures', 'last_error_code'])
      assert.equal(interrupted[key], previous[key]);
    assert.equal(Date.parse(interrupted.next_attempt_at) - Date.parse(interrupted.latest_attempt.started_at), 86400000);
    await makeDue(pool);
    assert.equal((await runOnce(b, async () => rows)).status, 'ok');
    const recovered = await status(pool);
    assert.equal(recovered.consecutive_failures, 0);
    assert.equal(recovered.last_error_code, null);
  } finally { a.release(true); b.release(true); }
});

test('cancelled Iguape cycle stops before next year without a result or partial observations', dbTest, async t => {
  const { pool } = await isolated(t);
  const db = await pool.connect();
  const controller = new AbortController();
  let requests = 0;
  try {
    await work({ client: db, signal: controller.signal, source: iguape.SOURCE, log: () => {},
      fetch: opts => iguape.fetchSnapshot({ ...opts,
        get: async () => { requests++; return '{"dados":[{"titulo":"Teste"}]}'; },
        delay: async () => { controller.abort(); }
      }) });
    const result = await status(pool, iguape.SOURCE);
    assert.equal(requests, 1);
    assert.equal(result.latest_attempt.state, 'interrupted');
    assert.equal(result.last_attempt_at, null);
    assert.equal(result.consecutive_failures, 0);
    assert.equal((await pool.query('SELECT 1 FROM discovery_candidates')).rowCount, 0);
    assert.equal((await pool.query('SELECT 1 FROM discovery_query_observations')).rowCount, 0);
  } finally { db.release(true); }
});

test('response hashes include empty years; candidate evidence only includes actual sightings in the last batch', dbTest, async t => {
  const { pool } = await isolated(t);
  const db = await pool.connect();
  const present = '{"dados":[{"titulo":"Concurso público","descricao":"ação"}]}';
  const empty = '{"dados":[["Nenhum registro encontrado."]]}';
  const year = new Date('2026-12-26Z');
  const fetch = included => options => iguape.fetchSnapshot({ ...options, now: year, delay: async () => {},
    get: async url => included.some(n => url.endsWith(n)) ? present : empty });
  try {
    await runOnce(db, fetch(['2025','2026']), iguape.SOURCE);
    await makeDue(db, iguape.SOURCE);
    await runOnce(db, fetch(['2026']), iguape.SOURCE);
    const { latest_attempt: attempt } = await status(pool, iguape.SOURCE);
    assert.deepEqual(attempt.responses.map(r => r.snapshot_count), [0, 1, 0]);
    assert.equal(attempt.snapshot_count, 1);
    const fingerprint = iguape.parseSnapshot(present)[0].fingerprint;
    const detail = await readDiscovery(db, ['inspect', fingerprint], iguape.SOURCE);
    assert.equal(detail.last_collection.id, attempt.id);
    assert.deepEqual(detail.last_collection.responses, [{ query_year: 2026, url: iguape.BASE + '2026',
      snapshot_count: 1, bytes: Buffer.byteLength(present), sha256: createHash('sha256').update(present).digest('hex') }]);
    assert.deepEqual(detail.observations.map(o => o.query_year), [2025, 2026]);
    await makeDue(db, iguape.SOURCE);
    assert.deepEqual(await runOnce(db, fetch([]), iguape.SOURCE), { status: 'ok', count: 0 });
    assert.deepEqual(await readDiscovery(db, ['inspect', fingerprint], iguape.SOURCE), detail);
  } finally { db.release(true); }
});

test('source backoff survives restart and Retry-After never shortens the default', dbTest, async t => {
  const { SourceUnavailable } = require('../src/discovery/retry-after');
  const { pool } = await isolated(t);
  const db = await pool.connect();
  try {
    for (const [header, seconds] of [['120', 3600], ['259200', 259200]]) {
      await makeDue(db);
      const result = await runOnce(db, async () => { throw new SourceUnavailable(429, header); });
      assert.deepEqual(result, { status: 'failed', code: 'DISCOVERY_RATE_LIMIT' });
      const saved = await status(pool);
      assert.equal(Date.parse(saved.next_attempt_at) - Date.parse(saved.last_attempt_at), seconds * 1000);
    }
    const expected = new Date(Date.now() + 5 * 86400000).toUTCString();
    await makeDue(db);
    await runOnce(db, async () => { throw new SourceUnavailable(503, expected); });
    assert.equal(Date.parse((await status(pool)).next_attempt_at), Date.parse(expected));
    const other = await pool.connect();
    try {
      assert.deepEqual(await runOnce(other, async () => rows), { status: 'waiting', waitMs: 86400000 });
      await makeDue(db);
      await runOnce(db, async () => { throw new SourceUnavailable(429, '9'.repeat(100)); });
      assert.deepEqual(await runOnce(other, async () => rows), { status: 'waiting', waitMs: 86400000 });
    } finally { other.release(true); }
  } finally { db.release(true); }
});

test('worker entry point fails closed without 014, and SIGTERM releases a sleeping source', dbTest, async t => {
  const { pool, schema } = await isolated(t, 13);
  const launch = () => fork(join(__dirname, '../src/discovery/worker.js'), [], {
    execArgv: ['--require', join(__dirname, 'fixtures/discovery-no-network.js')],
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL, PGOPTIONS: '-c search_path=' + schema, DISCOVERY_SOURCE: iguape.SOURCE },
    silent: true
  });
  const missing = launch();
  const stopped = once(missing, 'exit', { signal: AbortSignal.timeout(5000) });
  try { assert.deepEqual(await stopped, [1, null]); }
  finally { if (missing.exitCode === null) missing.kill('SIGKILL'); }
  await pool.query('INSERT INTO discovery_source_status(source, last_attempt_at) VALUES ($1,now())', [iguape.SOURCE]);
  await migrate(pool, 14, 14);
  const child = launch();
  const exit = once(child, 'exit');
  const lock = async () => (await pool.query(`SELECT 1 FROM pg_locks
    WHERE locktype = 'advisory' AND classid = 19017 AND objid = $1 AND objsubid = 2 AND granted
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`, [selectSource(iguape.SOURCE).lockId])).rowCount;
  try {
    for (let i = 0; i < 200 && child.exitCode === null && !await lock(); i++)
      await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(await lock(), 1);
    child.kill('SIGTERM');
    assert.deepEqual(await exit, [0, null]);
    assert.equal(await lock(), 0);
    assert.equal((await pool.query('SELECT 1 FROM discovery_attempts')).rowCount, 0);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});

test('lost PostgreSQL session cancels the Iguape cycle and a new owner observes the existing cooldown', dbTest, async t => {
  const { Client } = require('pg');
  const { pool, schema } = await isolated(t);
  const db = new Client({ connectionString: process.env.TEST_DATABASE_URL, options: '-c search_path=' + schema });
  await db.connect();
  let calls = 0;
  const get = async () => { calls++; return '{"dados":[{"titulo":"Abertura de concurso público"}]}'; };
  try {
    const ended = once(db, 'end');
    const fetch = options => iguape.fetchSnapshot({ ...options, get, delay: async () => {
      await db.end();
      await ended;
    } });
    await assert.rejects(runOnce(db, fetch, iguape.SOURCE));
    assert.equal(calls, 1);
    const before = await status(pool, iguape.SOURCE);
    assert.equal(before.latest_attempt.state, 'started');
    const next = await pool.connect();
    try {
      const result = await runOnce(next, fetch, iguape.SOURCE);
      assert.equal(result.status, 'waiting');
      assert.equal(calls, 1);
    } finally { next.release(true); }
    const after = await status(pool, iguape.SOURCE);
    assert.equal(after.next_attempt_at, before.next_attempt_at);
    assert.equal(after.latest_attempt.state, 'interrupted');
    assert.equal(after.last_attempt_at, null);
    assert.equal(after.last_error_code, null);
    assert.equal((await pool.query('SELECT * FROM discovery_candidates')).rowCount, 0);
  } finally { await db.end(); }
});
