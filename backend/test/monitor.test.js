'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');
const { PDFDocument } = require('pdf-lib');
const { claim, complete, fail, runOne } = require('../src/monitor/monitor');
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
    assert.deepEqual(await fail(pool, current, new Error('SOURCE_RESPONSE')), { owned: true, code: 'SOURCE_RESPONSE' });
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
    await pool.query("UPDATE monitor_discoveries SET review_state='reviewed',first_seen_at=now()-interval '2 days',last_seen_at=now()-interval '1 day' WHERE id=$1", [discoveries[0].id]);
    const prior = (await pool.query('SELECT * FROM monitor_discoveries WHERE id=$1', [discoveries[0].id])).rows[0];
    await due();
    let ingestCalls = 0;
    const guardedPool = {
      query: (...args) => pool.query(...args),
      connect: async () => {
        const client = await pool.connect();
        return {
          query: (sql, ...args) => {
            if (typeof sql === 'string' && sql.startsWith('INSERT INTO source_documents')) { ingestCalls++; throw Error('UNEXPECTED_INGEST'); }
            return client.query(sql, ...args);
          },
          release: () => client.release()
        };
      }
    };
    assert.equal((await runOne(guardedPool, options)).status, 'unchanged');
    assert.equal(ingestCalls, 0);
    const seen = (await pool.query(`SELECT d.*, s.last_checked_at
      FROM monitor_discoveries d JOIN monitored_sources s ON s.id=d.source_id
      WHERE d.id=$1`, [prior.id])).rows[0];
    assert.ok(seen.last_seen_at > prior.last_seen_at);
    assert.deepEqual(seen.last_seen_at, seen.last_checked_at);
    assert.deepEqual(seen.first_seen_at, prior.first_seen_at);
    assert.equal(seen.run_id, prior.run_id);
    assert.equal(seen.review_state, 'reviewed');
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
    let archiveCalls = 0;
    await assert.rejects(pool.query('UPDATE monitored_sources SET url=$2 WHERE id=$1', [id, changedUrl]), /MONITOR_SOURCE_URL_IMMUTABLE/);
    const moved = await runOne(guardedPool, {
      ...options,
      fetch: async () => { await pool.query('UPDATE monitored_sources SET enabled=false WHERE id=$1', [id]); return bytes; },
      archive: async () => { archiveCalls++; throw new Error('UNEXPECTED_ARCHIVE'); },
    });
    assert.equal(moved.status, 'lost');
    assert.equal(archiveCalls, 0);
    assert.equal(ingestCalls, 0);
    await pool.query('UPDATE monitored_sources SET enabled=true, lease_token=NULL, lease_until=NULL WHERE id=$1', [id]);
    await due();
    const expired = await runOne(guardedPool, {
      ...options,
      archive: async () => { archiveCalls++; await pool.query("UPDATE monitored_sources SET lease_until=now()-interval '1 second' WHERE id=$1", [id]); return { sha256: createHash('sha256').update(bytes).digest('hex') }; },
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
test('monitor rolls back ingestion when lease is lost during persistence', { skip: db !== local }, async () => {
  const admin = new Pool({ connectionString: db });
  const schema = 'monitor_fence_' + randomUUID().replaceAll('-', '');
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public` });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-monitor-fence-'));
  try {
    for (const file of ['001_initial.sql', '002_ingestion.sql', '005_monitor.sql', '006_monitor_url_immutable.sql']) await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
    const url = 'https://example.org/fence-' + randomUUID() + '.pdf';
    const id = (await pool.query("INSERT INTO monitored_sources(url,allowed_host,enabled,interval_seconds) VALUES($1,'example.org',true,300) RETURNING id", [url])).rows[0].id;
    const doc = await PDFDocument.create(); doc.addPage().drawText('Ficticio'); const bytes = Buffer.from(await doc.save());
    const expire = () => pool.query("UPDATE monitored_sources SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1", [id]);
    let expired = false;
    const wrappedPool = {
      query: (...args) => pool.query(...args),
      connect: async () => {
        const client = await pool.connect();
        return {
          query: async (sql, ...args) => {
            const result = await client.query(sql, ...args);
            if (!expired && typeof sql === 'string' && sql.startsWith('INSERT INTO ingested_pages')) { expired = true; await expire(); }
            return result;
          },
          release: () => client.release(),
        };
      },
    };
    const result = await runOne(wrappedPool, { allowedHosts: new Set(['example.org']), archiveDir: dir, fetch: async () => bytes });
    assert.equal(expired, true);
    assert.equal(result.status, 'lost');
    for (const table of ['source_documents', 'ingestion_runs', 'ingested_pages', 'monitor_discoveries']) {
      assert.equal((await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, 0, table);
    }
    const staleRow = (await pool.query('SELECT last_sha256, consecutive_failures FROM monitored_sources WHERE id=$1', [id])).rows[0];
    assert.deepEqual(staleRow, { last_sha256: null, consecutive_failures: 0 });
    const invalid = Buffer.from('%PDF-1.7 invalid');
    const bad = await runOne(pool, { allowedHosts: new Set(['example.org']), archiveDir: dir, fetch: async () => invalid });
    assert.equal(bad.status, 'failed');
    const invalidHash = createHash('sha256').update(invalid).digest('hex');
    assert.ok((await fs.stat(path.join(dir, `${invalidHash}.pdf`))).isFile());
    assert.equal((await pool.query('SELECT consecutive_failures FROM monitored_sources WHERE id=$1', [id])).rows[0].consecutive_failures, 1);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM ingestion_runs')).rows[0].n, 0);
    await pool.query("UPDATE monitored_sources SET next_check_at=clock_timestamp()-interval '1 second' WHERE id=$1", [id]);
    let discoveryAttempted = false;
    const failingPool = {
      query: (...args) => pool.query(...args),
      connect: async () => {
        const client = await pool.connect();
        return {
          query: (sql, ...args) => {
            if (typeof sql === 'string' && sql.includes('INSERT INTO monitor_discoveries')) { discoveryAttempted = true; throw Error('TEST_DISCOVERY_FAILURE'); }
            return client.query(sql, ...args);
          },
          release: () => client.release()
        };
      }
    };
    const failed = await runOne(failingPool, { allowedHosts: new Set(['example.org']), archiveDir: dir, fetch: async () => bytes });
    assert.equal(discoveryAttempted, true);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error, 'MONITOR_FAILED');
    for (const table of ['source_documents', 'ingestion_runs', 'ingested_pages', 'monitor_discoveries']) {
      assert.equal((await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, 0, table);
    }
    const failedRow = (await pool.query('SELECT last_sha256, consecutive_failures FROM monitored_sources WHERE id=$1', [id])).rows[0];
    assert.deepEqual(failedRow, { last_sha256: null, consecutive_failures: 2 });
for (const thrown of [new Error('SYNTHETIC_SECRET'), null, { get message() { throw new Error('PRIVATE'); } }]) {
  await pool.query("UPDATE monitored_sources SET next_check_at=clock_timestamp()-interval '1 second' WHERE id=$1", [id]);
  const sanitized = await runOne(pool, { allowedHosts: new Set(['example.org']), archiveDir: dir, fetch: async () => { throw thrown; } });
  assert.equal(sanitized.status, 'failed');
  assert.equal(sanitized.error, 'MONITOR_FAILED');
  assert.equal((await pool.query('SELECT last_error FROM monitored_sources WHERE id=$1', [id])).rows[0].last_error, 'MONITOR_FAILED');
}

  } finally {
    await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end(); await fs.rm(dir, { recursive: true, force: true });
  }
});
