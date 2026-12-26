'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { migrate } = require('./fixtures/discovery-postgres');
const { randomBytes, randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { SOURCE } = require('../src/discovery/olimpia');
const { transition } = require('../src/discovery/review');
const url = process.env.TEST_DATABASE_URL;

test('triage rejects invalid input before acquiring a connection', async () => {
  const pool = { connect: () => { throw new Error('connected'); } };
  const valid = { fingerprint: 'a'.repeat(64), requestId: randomUUID(), actor: 'reviewer',
    reason: 'Checked', from: 'pending', to: 'reviewed' };
  await assert.rejects(transition(pool, { ...valid, fingerprint: 'x' }), /DISCOVERY_REVIEW_HASH/);
  await assert.rejects(transition(pool, { ...valid, requestId: 'bad' }), /DISCOVERY_REVIEW_ID/);
  await assert.rejects(transition(pool, { ...valid, actor: '  ' }), /DISCOVERY_REVIEW_ACTOR/);
  await assert.rejects(transition(pool, { ...valid, reason: 'bad\nreason' }), /DISCOVERY_REVIEW_TEXT/);
  await assert.rejects(transition(pool, { ...valid, from: 'reviewed', to: 'dismissed' }), /DISCOVERY_REVIEW_TRANSITION/);
});

test('triage is atomic, auditable, idempotent and serialized in PostgreSQL', { skip: !url }, async () => {
  const pool = new Pool({ connectionString: url, max: 3 });
  const admin = await pool.connect();
  const schema = 'discovery_review_' + randomBytes(12).toString('hex');
  let created = false;
  const scoped = { connect: async () => {
    const db = await pool.connect();
    try { await db.query(`SET search_path TO "${schema}"`); return db; }
    catch (err) { db.release(); throw err; }
  } };
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await admin.query(`SET search_path TO "${schema}"`);
    await migrate(admin);
    const fingerprint = 'a'.repeat(64);
    await admin.query('INSERT INTO discovery_candidates(source,fingerprint,payload) VALUES ($1,$2,$3)',
      [SOURCE, fingerprint, { titulo: 'Teste' }]);
    const base = { fingerprint, requestId: randomUUID(), actor: 'reviewer',
      reason: 'Checked', from: 'pending', to: 'reviewed' };
    const broken = { connect: async () => {
      const db = await scoped.connect();
      return { query: (sql, args) => sql.startsWith('INSERT INTO discovery_review_events')
        ? Promise.reject(new Error('INJECTED')) : db.query(sql, args), release: () => db.release() };
    } };
    await assert.rejects(transition(broken, base), /INJECTED/);
    assert.equal((await admin.query('SELECT review_state FROM discovery_candidates')).rows[0].review_state, 'pending');
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM discovery_review_events')).rows[0].n, 0);
    const first = await transition(scoped, base);
    assert.equal(first.state, 'reviewed');
    assert.equal(first.reused, false);
    const retry = await transition(scoped, base);
    assert.equal(retry.eventId, first.eventId);
    assert.equal(retry.reused, true);
    await assert.rejects(transition(scoped, { ...base, reason: 'Changed' }), /DISCOVERY_REVIEW_REQUEST_CONFLICT/);
    await assert.rejects(transition(scoped, { ...base, requestId: randomUUID(), to: 'dismissed' }), /DISCOVERY_REVIEW_STATE_CONFLICT/);
    await transition(scoped, { ...base, requestId: randomUUID(), from: 'reviewed', to: 'pending' });
    const oldRetry = await transition(scoped, base);
    assert.equal(oldRetry.currentState, 'pending');
    const outcomes = await Promise.allSettled([
      transition(scoped, { ...base, requestId: randomUUID(), to: 'reviewed' }),
      transition(scoped, { ...base, requestId: randomUUID(), to: 'dismissed' })
    ]);
    assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
    const failure = outcomes.find(x => x.status === 'rejected');
    assert.match(failure.reason.message, /DISCOVERY_REVIEW_STATE_CONFLICT/);
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM discovery_review_events')).rows[0].n, 3);
    assert.equal((await admin.query("SELECT payload->>'titulo' AS title FROM discovery_candidates")).rows[0].title, 'Teste');
    await assert.rejects(transition(scoped, { ...base, fingerprint: 'b'.repeat(64), requestId: randomUUID() }), /DISCOVERY_REVIEW_NOT_FOUND/);
    const apiHash = 'c'.repeat(64);
    await admin.query('INSERT INTO discovery_candidates(source,fingerprint,payload) VALUES ($1,$2,$3)', [SOURCE, apiHash, { titulo: 'API test' }]);
    await admin.query('INSERT INTO discovery_candidates(source,fingerprint,payload) VALUES ($1,$2,$3)', ['iguape-sp', apiHash, { titulo: 'Iguape' }]);
    await admin.query(`INSERT INTO discovery_query_observations(source, fingerprint, query_year) VALUES ($1,$2,2025), ($1,$2,2026)`, ["iguape-sp", apiHash]);
    const { createApp } = require('../src/app');
    const { discoveryOptions } = require('../src/discovery/server-options');
    const options = await discoveryOptions({ DISCOVERY_REVIEW_ENABLED: '1' }, { query: (...args) => admin.query(...args), connect: scoped.connect });
    const app = createApp({ repo: {}, report: () => {}, verify: async () => ({ uid: 'api-reviewer', radar_monitor_reviewer: true }), ...options });
    try {
      const detail = await app.inject({ method: 'GET', url: '/v1/internal/discovery/candidates/' + apiHash, headers: { authorization: 'Bearer valid' } });
      assert.equal(detail.statusCode, 200);
      assert.equal(detail.json().candidate.payload.titulo, 'API test');
      const req = { method: 'POST', url: '/v1/internal/discovery/candidates/' + apiHash + '/triage', headers: { authorization: 'Bearer valid' },
        payload: { requestId: randomUUID(), from: 'pending', to: 'reviewed', reason: 'Checked through API' } };
      assert.equal((await app.inject({ ...req, headers: {} })).statusCode, 401);
      const response = await app.inject(req);
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().state, 'reviewed');
      assert.equal(response.json().reused, false);
      const again = await app.inject(req);
      assert.equal(again.statusCode, 200);
      assert.equal(again.json().reused, true);
      assert.equal((await app.inject({ ...req, payload: { ...req.payload, reason: 'Changed' } })).statusCode, 409);
      assert.equal((await app.inject({ ...req, payload: { ...req.payload, requestId: randomUUID() } })).statusCode, 409);
      const events = await admin.query('SELECT actor,reason,from_state,to_state FROM discovery_review_events WHERE fingerprint=$1', [apiHash]);
      assert.deepEqual(events.rows, [{ actor: 'api-reviewer', reason: 'Checked through API', from_state: 'pending', to_state: 'reviewed' }]);
      assert.equal((await admin.query('SELECT review_state FROM discovery_candidates WHERE fingerprint=$1 AND source=$2', [apiHash, SOURCE])).rows[0].review_state, 'reviewed');
      const igDetail = await app.inject({ method: 'GET', url: '/v1/internal/discovery/candidates/' + apiHash + '?source=iguape-sp', headers: req.headers });
      assert.equal(igDetail.statusCode, 200);
      assert.equal(igDetail.json().candidate.payload.titulo, 'Iguape');
      const observations = igDetail.json().observations;
      assert.deepEqual(observations.map(x => [x.query_year, x.query_url]), [[2025, "https://www.iguape.sp.gov.br/portal/dados-abertos/concursos/2025"], [2026, "https://www.iguape.sp.gov.br/portal/dados-abertos/concursos/2026"]]);
      assert.ok(observations.every(x => Date.parse(x.first_seen_at) <= Date.parse(x.last_seen_at)));

      const igReq = { ...req, url: req.url + '?source=iguape-sp', payload: { ...req.payload, to: 'dismissed' } };
      const igResult = await app.inject(igReq);
      assert.equal(igResult.statusCode, 200);
      assert.equal(igResult.json().state, 'dismissed');
      assert.equal((await app.inject(igReq)).json().reused, true);
      const states = await admin.query('SELECT source,review_state FROM discovery_candidates WHERE fingerprint=$1 ORDER BY source', [apiHash]);
      assert.deepEqual(states.rows, [{ source: 'iguape-sp', review_state: 'dismissed' }, { source: SOURCE, review_state: 'reviewed' }]);
      assert.equal((await app.inject({ ...igReq, url: req.url + '?source=unknown' })).statusCode, 400);
    } finally { await app.close(); }
  } finally {
    if (created) { await admin.query('SET search_path TO public'); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); }
    admin.release();
    await pool.end();
  }
});

