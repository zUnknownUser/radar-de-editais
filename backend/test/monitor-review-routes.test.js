'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createApp } = require('../src/app');
const base = '/v1/internal/monitor/discoveries';
const id = randomUUID(), requestId = randomUUID(), sha256 = 'a'.repeat(64);
const payload = { requestId, from: 'pending', to: 'reviewed', sha256, reason: 'checked source' };
const headers = { authorization: 'Bearer good' };
function setup() {
  const calls = [];
  const store = {
    listPending: async after => { calls.push(['list', after]); return { items: [], next_cursor: null }; },
    show: async value => { calls.push(['show', value]); return { id: value }; },
    page: async (value, n) => { calls.push(['page', value, n]); return { page_number: n }; },
    transition: async input => { calls.push(['transition', input]); return { state: input.to }; }
  };
  const verify = async token => {
    if (token === 'revoked') throw Object.assign(new Error('revoked'), { code: 'auth/id-token-revoked' });
    if (token === 'baduid') return { uid: ' ', radar_monitor_reviewer: true };
    if (token === 'inherited') return Object.assign(Object.create({ radar_monitor_reviewer: true }), { uid: 'u' });
    return { uid: 'reviewer-1', radar_monitor_reviewer: token === 'good' ? true : 'true' };
  };
  return { calls, store, verify, app: createApp({ repo: {}, verify, monitorReviewStore: store }) };
}
test('review routes are absent by default and fail closed on incomplete dependencies', async () => {
  const app = createApp({ repo: {}, verify: async () => ({ uid: 'u', radar_monitor_reviewer: true }) });
  assert.equal((await app.inject({ method: 'GET', url: base, headers })).statusCode, 404);
  await app.close();
  assert.throws(() => createApp({ repo: {}, verify: null, monitorReviewStore: {} }), /MONITOR_REVIEW_CONFIG/);
});
test('auth, strict schemas, actor derivation, reads and error mapping', async () => {
  const { app, calls, store } = setup();
  try {
    for (const [authorization, status] of [[undefined, 401], ['Basic good', 401], ['Bearer revoked', 401], ['Bearer baduid', 401], ['Bearer no', 403], ['Bearer inherited', 403]]) {
      const res = await app.inject({ method: 'GET', url: base, headers: authorization ? { authorization } : {} });
      assert.equal(res.statusCode, status); assert.equal(res.headers['cache-control'], 'no-store');
    }
    assert.equal(calls.length, 0);
    for (const url of [base + '?other=x', base + '?after=oops', base + '/oops', base + '/' + id + '/pages/0']) {
      const res = await app.inject({ method: 'GET', url, headers });
      assert.equal(res.statusCode, 400); assert.equal(res.headers['cache-control'], 'no-store');
    }
    for (const bad of [{ ...payload, actor: 'spoof' }, { ...payload, id }, { ...payload, to: 'published' }, { ...payload, sha256: 'bad' }, { ...payload, reason: '' }, { ...payload, reason: 42 }, { ...payload, reason: null }]) {
      assert.equal((await app.inject({ method: 'POST', url: base + '/' + id + '/triage', headers, payload: bad })).statusCode, 400);
    }
    assert.equal(calls.length, 0);
    assert.equal((await app.inject({ method: 'GET', url: base + '?after=' + id, headers })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: base + '/' + id, headers })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: base + '/' + id + '/pages/2', headers })).statusCode, 200);
    let res = await app.inject({ method: 'POST', url: base + '/' + id + '/triage', headers, payload });
    assert.equal(res.statusCode, 200); assert.equal(res.headers['cache-control'], 'no-store');
    assert.deepEqual(calls, [['list', id], ['show', id], ['page', id, 2], ['transition', { ...payload, id, actor: 'reviewer-1' }]]);
    for (const [message, status] of [['REVIEW_NOT_FOUND', 404], ['REVIEW_HASH_CONFLICT', 409], ['REVIEW_STATE_CONFLICT', 409], ['REVIEW_REQUEST_CONFLICT', 409], ['REVIEW_TEXT', 400], ['secret failure', 500]]) {
      store.transition = async () => { throw new Error(message); };
      res = await app.inject({ method: 'POST', url: base + '/' + id + '/triage', headers, payload });
      assert.equal(res.statusCode, status); assert.equal(res.headers['cache-control'], 'no-store');
      assert.ok(!res.body.includes(message));
    }
  } finally { await app.close(); }
});
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { monitorReviewStore } = require('../src/monitor/monitor-review-store');
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
test('review HTTP adapter uses isolated database and records verified actor', { skip: db !== local }, async () => {
  const schema = `route_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: db });
  let pool, app, created = false;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`); created = true;
    pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public` });
    for (const file of ['001_initial.sql', '002_ingestion.sql', '005_monitor.sql', '006_monitor_url_immutable.sql', '007_monitor_review_events.sql']) {
      await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
    }
    const url = 'https://example.org/test.pdf';
    const source = (await pool.query("INSERT INTO monitored_sources(url,allowed_host) VALUES($1,'example.org') RETURNING id", [url])).rows[0].id;
    const doc = (await pool.query('INSERT INTO source_documents(url,sha256,page_count) VALUES($1,$2,1) RETURNING id', [url, sha256])).rows[0].id;
    const run = (await pool.query("INSERT INTO ingestion_runs(url,sha256,extractor_version,status,source_id) VALUES($1,$2,'fixture','complete',$3) RETURNING id", [url, sha256, doc])).rows[0].id;
    await pool.query("INSERT INTO ingested_pages(run_id,page_number,text_content,has_text) VALUES($1,1,'fixture text',true)", [run]);
    const discovery = (await pool.query('INSERT INTO monitor_discoveries(source_id,sha256,run_id) VALUES($1,$2,$3) RETURNING id', [source, sha256, run])).rows[0].id;
    app = createApp({ repo: {}, verify: async token => {
      if (token !== 'good') throw Object.assign(new Error('invalid token'), { code: 'auth/invalid-id-token' });
      return { uid: 'verified-uid', radar_monitor_reviewer: true };
    }, monitorReviewStore: monitorReviewStore(pool) });
    let res = await app.inject({ method: 'GET', url: base, headers });
    assert.equal(res.statusCode, 200); assert.equal(res.json().items[0].id, discovery);
    res = await app.inject({ method: 'GET', url: base + '/' + discovery, headers });
    assert.equal(res.statusCode, 200); assert.equal(res.json().sha256, sha256);
    res = await app.inject({ method: 'GET', url: base + '/' + discovery + '/pages/1', headers });
    assert.equal(res.statusCode, 200); assert.equal(res.json().text, 'fixture text');
    const action = { method: 'POST', url: base + '/' + discovery + '/triage', headers, payload };
    res = await app.inject(action); assert.equal(res.statusCode, 200); assert.equal(res.json().reused, false);
    res = await app.inject(action); assert.equal(res.statusCode, 200); assert.equal(res.json().reused, true);
    res = await app.inject({ ...action, payload: { ...payload, reason: 'different' } }); assert.equal(res.statusCode, 409);
    const events = (await pool.query('SELECT actor,reason FROM monitor_review_events WHERE discovery_id=$1', [discovery])).rows;
    assert.deepEqual(events, [{ actor: 'verified-uid', reason: 'checked source' }]);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM opportunities')).rows[0].n, 0);
  } finally {
    if (app) await app.close();
    if (pool) await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
