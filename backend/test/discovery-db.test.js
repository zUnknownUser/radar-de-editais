'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { migrate, serializeWorkers, makeDue } = require('./fixtures/discovery-postgres');
const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');
const { parseSnapshot } = require('../src/discovery/olimpia');
const { runOnce } = require('../src/discovery/worker');
const { readDiscovery } = require('../src/discovery/read');
const url = process.env.TEST_DATABASE_URL;

test('discovery migration and persistence on isolated PostgreSQL schema', { skip: !url }, async () => {
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = await pool.connect();
  const schema = 'discovery_test_' + randomBytes(12).toString('hex');
  let created = false;
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await db.query(`SET search_path TO "${schema}"`);
    await serializeWorkers(db);
    await migrate(db);
    const rows = parseSnapshot('[{"titulo":"Concurso de teste","situacao":"Em Andamento"}]');
    await runOnce(db, async () => rows);
    await makeDue(db);
    await runOnce(db, async () => rows);
    const list = await readDiscovery(db, ['list']);
    assert.equal(list.candidates.length, 1);
    assert.equal(list.candidates[0].fingerprint, rows[0].fingerprint);
    assert.equal((await readDiscovery(db, ['inspect', rows[0].fingerprint])).candidate.payload.titulo, 'Concurso de teste');
    await makeDue(db);
    await runOnce(db, async () => { throw new Error('DISCOVERY_TIMEOUT'); });
    const status = await readDiscovery(db, ['status']);
    assert.equal(status.status.consecutive_failures, 1);
    assert.equal(status.status.last_error_code, 'DISCOVERY_TIMEOUT');
    assert.ok(status.status.last_success_at);
    await makeDue(db);
    await assert.rejects(runOnce(db, async () => [{ fingerprint: 'invalid', payload: {} }]));
    assert.equal((await readDiscovery(db, ['list'])).candidates.length, 1);
    assert.equal((await readDiscovery(db, ['status'])).status.consecutive_failures, 1);
  } finally {
    if (created) { await db.query('SET search_path TO public'); await db.query(`DROP SCHEMA "${schema}" CASCADE`); }
    db.release(true);
    await pool.end();
  }
});

test('discovery HTTP adapter reads an isolated PostgreSQL schema', { skip: !url }, async () => {
  const { createApp } = require('../src/app');
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = await pool.connect();
  const schema = 'discovery_http_' + randomBytes(12).toString('hex');
  let created = false, app;
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await db.query(`SET search_path TO "${schema}"`);
    await serializeWorkers(db);
    await migrate(db);
    const rows = parseSnapshot('[{"titulo":"Concurso HTTP","situacao":"Em Andamento"}]');
    await runOnce(db, async () => rows);
    app = createApp({ repo: {}, verify: async () => ({ uid: 'test', radar_monitor_reviewer: true }), discoveryRead: args => readDiscovery(db, args), report: () => {} });
    const headers = { authorization: 'Bearer test' };
    let r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/candidates', headers });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().candidates[0].fingerprint, rows[0].fingerprint);
    r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/candidates/' + rows[0].fingerprint, headers });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().candidate.payload.titulo, 'Concurso HTTP');
    r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/status', headers });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().status.consecutive_failures, 0);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM discovery_candidates')).rows[0].n, 1);
  } finally {
    if (app) await app.close();
    if (created) { await db.query('SET search_path TO public'); await db.query(`DROP SCHEMA "${schema}" CASCADE`); }
    db.release(true);
    await pool.end();
  }
});

