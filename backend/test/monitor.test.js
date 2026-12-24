'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');
const { PDFDocument } = require('pdf-lib');
const { claim, complete, fail, runOne } = require('../src/monitor');
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
test('monitor leases, retries, change detection and review queue', { skip: db !== local }, async () => {
  const admin = new Pool({ connectionString: db });
  const schema = 'monitor_test_' + randomUUID().replaceAll('-', '');
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public` });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-monitor-test-'));
  const url = 'https://example.org/monitor-' + randomUUID() + '.pdf';
  const changedUrl = url.replace('.pdf', '-moved.pdf');
  let id;
  const due = () => pool.query("UPDATE monitored_sources SET next_check_at=now()-interval '1 second' WHERE id=$1", [id]);
  const makePdf = async text => { const doc = await PDFDocument.create(); doc.addPage().drawText(text); return Buffer.from(await doc.save()); };
  try {
    for (const file of ['001_initial.sql', '002_ingestion.sql', '005_monitor.sql', '006_monitor_url_immutable.sql']) await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
    id = (await pool.query("INSERT INTO monitored_sources(url,allowed_host,enabled,interval_seconds) VALUES($1,'example.org',true,300) RETURNING id", [url])).rows[0].id;
    const pair = await Promise.all([claim(pool), claim(pool)]);
    assert.equal(pair.filter(Boolean).length, 1);
    const stale = pair.find(Boolean);
    await pool.query("UPDATE monitored_sources SET lease_until=now()-interval '1 second' WHERE id=$1", [id]);
    const current = await claim(pool);
    assert.notEqual(current.lease_token, stale.lease_token);
    assert.equal(await complete(pool, stale, 'a'.repeat(64), null), false);
    const beforeMismatch = (await pool.query('SELECT * FROM monitored_sources WHERE id=$1', [id])).rows[0];
    await assert.rejects(complete(pool, current, 'a'.repeat(64), randomUUID()), /MONITOR_RUN_MISMATCH/);
    assert.deepEqual((await pool.query('SELECT * FROM monitored_sources WHERE id=$1', [id])).rows[0], beforeMismatch);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM monitor_discoveries WHERE source_id=$1', [id])).rows[0].n, 0);
    assert.deepEqual(await fail(pool, current, new Error('TEST_FAILURE')), { owned: true, code: 'TEST_FAILURE' });
    let row = (await pool.query('SELECT * FROM monitored_sources WHERE id=$1', [id])).rows[0];
    assert.equal(row.consecutive_failures, 1);
    assert.ok(row.next_check_at > new Date());
    await due();
    let bytes = await makePdf('Primeiro documento ficticio');
    const options = { allowedHosts: new Set(['example.org']), archiveDir: dir, fetch: async () => bytes };
    assert.equal((await runOne(pool, options)).status, 'changed');
    let discoveries = (await pool.query('SELECT * FROM monitor_discoveries WHERE source_id=$1', [id])).rows;
    assert.equal(discoveries.length, 1);
    assert.equal(discoveries[0].review_state, 'pending');
    await pool.query("UPDATE monitor_discoveries SET review_state='reviewed' WHERE id=$1", [discoveries[0].id]);
    await due();
    assert.equal((await runOne(pool, { ...options, ingest: async () => { throw Error('SHOULD_NOT_INGEST'); } })).status, 'unchanged');
    const original = bytes;
    bytes = await makePdf('Segundo documento ficticio');
    await due();
    assert.equal((await runOne(pool, options)).status, 'changed');
    bytes = original;
    await due();
    assert.equal((await runOne(pool, options)).status, 'changed');
    discoveries = (await pool.query('SELECT * FROM monitor_discoveries WHERE source_id=$1', [id])).rows;
    assert.equal(discoveries.length, 2);
    assert.equal(discoveries.filter(d => d.review_state === 'reviewed').length, 1);
    await due();
    assert.equal((await runOne(pool, { ...options, allowedHosts: new Set() })).status, 'failed');
    row = (await pool.query('SELECT * FROM monitored_sources WHERE id=$1', [id])).rows[0];
    assert.equal(row.last_error, 'MONITOR_HOST_DENIED');
    await due();
    bytes = await makePdf('Terceiro documento ficticio');
    let archiveCalls = 0, ingestCalls = 0;
    await assert.rejects(pool.query('UPDATE monitored_sources SET url=$2 WHERE id=$1', [id, changedUrl]), /MONITOR_SOURCE_URL_IMMUTABLE/);
    const moved = await runOne(pool, {
      ...options,
      fetch: async () => { await pool.query('UPDATE monitored_sources SET enabled=false WHERE id=$1', [id]); return bytes; },
      archive: async () => { archiveCalls++; throw new Error('UNEXPECTED_ARCHIVE'); },
      ingest: async () => { ingestCalls++; throw new Error('UNEXPECTED_INGEST'); },
    });
    assert.equal(moved.status, 'lost');
    assert.equal(archiveCalls, 0);
    assert.equal(ingestCalls, 0);
    await pool.query('UPDATE monitored_sources SET enabled=true, lease_token=NULL, lease_until=NULL WHERE id=$1', [id]);
    await due();
    const expired = await runOne(pool, {
      ...options,
      archive: async () => { archiveCalls++; await pool.query("UPDATE monitored_sources SET lease_until=now()-interval '1 second' WHERE id=$1", [id]); return {}; },
      ingest: async () => { ingestCalls++; throw new Error('UNEXPECTED_INGEST'); },
    });
    assert.equal(expired.status, 'lost');
    assert.equal(archiveCalls, 1);
    assert.equal(ingestCalls, 0);
    await pool.query('UPDATE monitored_sources SET enabled=false, lease_token=NULL, lease_until=NULL WHERE id=$1', [id]);
    bytes = original;
    const nextId = (await pool.query("INSERT INTO monitored_sources(url,allowed_host,enabled,interval_seconds) VALUES($1,'example.org',true,300) RETURNING id", [changedUrl])).rows[0].id;
    const next = await runOne(pool, options);
    assert.equal(next.status, 'changed');
    assert.equal(next.sourceId, nextId);
    const nextDiscoveries = (await pool.query('SELECT d.review_state, r.url FROM monitor_discoveries d JOIN ingestion_runs r ON r.id=d.run_id WHERE d.source_id=$1', [nextId])).rows;
    assert.equal(nextDiscoveries.length, 1);
    assert.equal(nextDiscoveries[0].review_state, 'pending');
    assert.equal(nextDiscoveries[0].url, changedUrl);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
