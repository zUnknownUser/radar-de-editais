'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Pool } = require('pg');
const { readDiscovery } = require('../src/discovery/read');
const { SOURCE } = require('../src/discovery/olimpia');
const { createApp } = require('../src/app');

const url = process.env.TEST_DATABASE_URL;
test('keyset pagination preserves ties and microseconds in isolated PostgreSQL', { skip: !url }, async () => {
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = await pool.connect();
  const schema = 'discovery_page_' + randomBytes(12).toString('hex');
  let created = false, app;
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await db.query(`SET search_path TO "${schema}"`);
    for (const name of ['010_discovery.sql', '012_discovery_pagination.sql']) await db.query(readFileSync(join(__dirname, '../migrations', name), 'utf8'));
    const indexes = await db.query('SELECT indexname FROM pg_indexes WHERE schemaname = $1', [schema]);
    assert.ok(indexes.rows.some(r => r.indexname === 'discovery_candidates_page'));
    assert.ok(!indexes.rows.some(r => r.indexname === 'discovery_candidates_pending'));
    await db.query(`INSERT INTO discovery_candidates (source, fingerprint, payload, first_seen_at) SELECT $1, lpad(to_hex(g), 64, '0'), jsonb_build_object('titulo', g::text), TIMESTAMPTZ '2026-12-26 12:00:00.123456+00' - (CASE WHEN g > 60 THEN interval '1 microsecond' ELSE interval '0' END) FROM generate_series(1, 120) AS g`, [SOURCE]);
    await db.query(`INSERT INTO discovery_candidates (source, fingerprint, payload, review_state) VALUES ($1, $2, '{}', 'reviewed'), ('other', $2, '{}', 'pending')`, [SOURCE, 'f'.repeat(64)]);
    const expected = (await db.query("SELECT fingerprint FROM discovery_candidates WHERE source = $1 AND review_state = 'pending' ORDER BY first_seen_at DESC, fingerprint DESC", [SOURCE])).rows.map(r => r.fingerprint);
    const seen = [];
    let cursor;
    do {
      const page = await readDiscovery(db, ['list', 'pending', cursor]);
      seen.push(...page.candidates.map(r => r.fingerprint));
      cursor = page.nextCursor || undefined;
    } while (cursor);
    assert.deepEqual(seen, expected);
    assert.equal(seen.length, 120);
    assert.equal(new Set(seen).size, 120);
    assert.equal((await readDiscovery(db, ['list', 'reviewed'])).candidates.length, 1);
    app = createApp({ repo: {}, verify: async () => ({ uid: 'reviewer', radar_monitor_reviewer: true }), discoveryRead: (args, source) => readDiscovery(db, args, source), report: () => {} });
    const headers = { authorization: 'Bearer test' };
    let r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/candidates', headers });
    assert.equal(r.statusCode, 200);
    const first = r.json();
    assert.equal(first.candidates.length, 50);
    r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/candidates?cursor=' + encodeURIComponent(first.nextCursor), headers });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json().candidates.map(c => c.fingerprint), expected.slice(50, 100));
    r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/candidates?state=reviewed&cursor=' + encodeURIComponent(first.nextCursor), headers });
    assert.equal(r.statusCode, 400);
    r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/candidates?cursor=garbage', headers });
    assert.equal(r.statusCode, 400);
    const iguape = require('../src/discovery/iguape').SOURCE;
    await db.query("INSERT INTO discovery_candidates (source, fingerprint, payload, first_seen_at) SELECT $1, lpad(to_hex(g + 1000), 64, '0'), jsonb_build_object('titulo', g::text), TIMESTAMPTZ '2026-12-26 12:00:00.123456+00' - (CASE WHEN g > 60 THEN INTERVAL '1 microsecond' ELSE INTERVAL '0' END) FROM generate_series(1, 120) AS g", [iguape]);
    const expectedIguape = (await db.query("SELECT fingerprint FROM discovery_candidates WHERE source = $1 AND review_state = 'pending' ORDER BY first_seen_at DESC, fingerprint DESC", [iguape])).rows.map(row => row.fingerprint);
    const base = '/v1/internal/discovery/candidates?source=' + encodeURIComponent(iguape);
    r = await app.inject({ method: 'GET', url: base + '&cursor=' + encodeURIComponent(first.nextCursor), headers });
    assert.equal(r.statusCode, 400);
    const fromIguape = [];
    let nextIguape;
    let firstIguapeCursor;
    do {
      r = await app.inject({ method: 'GET', url: base + (nextIguape ? '&cursor=' + encodeURIComponent(nextIguape) : ''), headers });
      assert.equal(r.statusCode, 200);
      const page = r.json();
      fromIguape.push(...page.candidates.map(row => row.fingerprint));
      nextIguape = page.nextCursor;
      if (!firstIguapeCursor) firstIguapeCursor = nextIguape;
    } while (nextIguape && fromIguape.length < 200);
    assert.deepEqual(fromIguape, expectedIguape);
    assert.equal(fromIguape.length, 120);
    r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/candidates?cursor=' + encodeURIComponent(firstIguapeCursor), headers });
    assert.equal(r.statusCode, 400);
  } finally {
    if (app) await app.close();
    if (created) { await db.query('SET search_path TO public'); await db.query(`DROP SCHEMA "${schema}" CASCADE`); }
    db.release();
    await pool.end();
  }
});
