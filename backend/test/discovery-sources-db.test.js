'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { migrate, serializeWorkers, makeDue } = require('./fixtures/discovery-postgres');
const { Pool } = require('pg');
const { runOnce } = require('../src/discovery/worker');
const { selectSource } = require('../src/discovery/sources');
const iguape = require('../src/discovery/iguape');
const url = process.env.TEST_DATABASE_URL;

test('sources preserve independent snapshots and failure status', { skip: !url }, async () => {
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = await pool.connect();
  const schema = 'discovery_sources_' + randomBytes(12).toString('hex');
  let created = false;
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await db.query(`SET search_path TO "${schema}"`);
    await serializeWorkers(db);
    await migrate(db);
    const a = selectSource().source;
    const b = selectSource(iguape.SOURCE).source;
    const rows = [{ fingerprint: 'a'.repeat(64), queryYears: [2025, 2026], payload: { titulo: 'Teste' } }];
    assert.deepEqual(await runOnce(db, async () => rows, a), { status: 'ok', count: 1 });
    assert.deepEqual(await runOnce(db, async () => rows, b), { status: 'ok', count: 1 });
    await db.query("UPDATE discovery_query_observations SET last_seen_at = to_timestamp(0)");
    await makeDue(db, b);
    await runOnce(db, async () => [{ ...rows[0], queryYears: [2026, 2027] }], b);
    const obs = await db.query("SELECT source, query_year, last_seen_at > to_timestamp(0) AS refreshed FROM discovery_query_observations ORDER BY query_year");
    assert.deepEqual(obs.rows.map(x => [x.source, x.query_year, x.refreshed]), [[b, 2025, false], [b, 2026, true], [b, 2027, true]]);
    await makeDue(db, b);
    const invalid = await runOnce(db, async () => [{ ...rows[0], queryYears: [2026, 2026] }], b);
    assert.deepEqual(invalid, { status: "failed", code: "DISCOVERY_RESPONSE" });
    await makeDue(db, b);
    await runOnce(db, async () => [{ ...rows[0], queryYears: [2026] }], b);
    const broken = Object.create(db);
    broken.query = async (...args) => {
      if (args[0].includes('INSERT INTO discovery_query_observations')) throw new Error('obs-db');
      return db.query(...args);
    };
    const fresh = [{ fingerprint: "b".repeat(64), payload: { titulo: "Novo" }, queryYears: [2028] }];
    await makeDue(db, b);
    await assert.rejects(runOnce(broken, async () => fresh, b), /obs-db/);
    const rolledBack = await db.query("SELECT count(*)::int AS n FROM discovery_candidates WHERE fingerprint = $1", [fresh[0].fingerprint]);
    assert.equal(rolledBack.rows[0].n, 0);
    await makeDue(db, b);
    assert.equal((await runOnce(db, async () => { throw new Error('DISCOVERY_NETWORK'); }, b)).status, 'failed');
    const candidates = await db.query('SELECT source, fingerprint FROM discovery_candidates');
    assert.equal(candidates.rowCount, 2);
    assert.deepEqual(new Set(candidates.rows.map(row => row.source)), new Set([a, b]));
    assert.ok(candidates.rows.every(row => row.fingerprint === rows[0].fingerprint));
    const states = await db.query('SELECT source, consecutive_failures, last_error_code FROM discovery_source_status');
    const state = Object.fromEntries(states.rows.map(row => [row.source, row]));
    assert.equal(state[a].consecutive_failures, 0);
    assert.equal(state[a].last_error_code, null);
    assert.equal(state[b].consecutive_failures, 1);
    assert.equal(state[b].last_error_code, 'DISCOVERY_NETWORK');
  } finally {
    if (created) {
      await db.query('SET search_path TO public');
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    }
    db.release(true);
    await pool.end();
  }
});

test('advisory locks exclude duplicate workers but isolate sources', { skip: !url }, async () => {
  const lease = require('../src/discovery/lease');
  const a = selectSource();
  const b = selectSource(iguape.SOURCE);
  const pool = new Pool({ connectionString: url, max: 2 });
  const one = await pool.connect();
  let two;
  try {
    await serializeWorkers(one);
    two = await pool.connect();
    assert.equal(await lease.tryAcquire(one, a.lockId), true);
    assert.equal(await lease.tryAcquire(two, a.lockId), false);
    assert.equal(await lease.tryAcquire(two, b.lockId), true);
    assert.equal(await lease.release(one, a.lockId), true);
    assert.equal(await lease.tryAcquire(two, a.lockId), true);
    assert.equal(await lease.release(two, a.lockId), true);
    assert.equal(await lease.release(two, b.lockId), true);
  } finally {
    one.release(true);
    if (two) two.release(true);
    await pool.end();
  }
});

