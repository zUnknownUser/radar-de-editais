'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { Pool } = require('pg');
const { PDFDocument } = require('pdf-lib');
const { runOne, renew } = require('../src/monitor/monitor');
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
test('renewal supports acquisition and fails closed before ingestion', { skip: db !== local, timeout: 15000 }, async () => {
  const schema = `monitor_renew_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: db });
  let pool, dir, created = false;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public`, max: 1, connectionTimeoutMillis: 3000 });
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-renew-'));
    for (const file of ['001_initial.sql', '002_ingestion.sql', '005_monitor.sql', '006_monitor_url_immutable.sql']) {
      await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
    }
    const pdf = await PDFDocument.create();
    pdf.addPage().drawText('Synthetic renewal fixture');
    const bytes = Buffer.from(await pdf.save());
    const base = { allowedHosts: new Set(['example.org']), archiveDir: dir };
    const add = async label => (await pool.query("INSERT INTO monitored_sources(url,allowed_host,enabled,interval_seconds) VALUES($1,'example.org',true,300) RETURNING id", [`https://example.org/${label}.pdf`])).rows[0].id;
    const disable = async id => pool.query('UPDATE monitored_sources SET enabled=false WHERE id=$1', [id]);
    const firstId = await add('ok');
    let notify, count = 0;
    const renewed = new Promise(resolve => { notify = resolve; });
    const success = await runOne(pool, { ...base, heartbeatIntervalMs: 5,
      renewLease: async (p, source) => { const ok = await renew(p, source); count++; notify(); return ok; },
      fetch: async () => { await renewed; return bytes; } });
    assert.equal(success.status, 'changed');
    assert.equal(success.sourceId, firstId);
    assert.ok(count >= 2);
    const after = count;
    await delay(30);
    assert.equal(count, after);
    await disable(firstId);
    for (const mode of ['false', 'error']) {
      const id = await add(mode);
      let signal;
      const attempted = new Promise(resolve => { signal = resolve; });
      const result = await runOne(pool, { ...base, heartbeatIntervalMs: 5,
        renewLease: async () => { signal(); if (mode === 'error') throw new Error('db failed'); return false; },
        fetch: async () => { await attempted; return bytes; } });
      assert.equal(result.status, 'lost');
      assert.equal(result.sourceId, id);
      const row = (await pool.query('SELECT last_sha256,last_error,consecutive_failures FROM monitored_sources WHERE id=$1', [id])).rows[0];
      assert.deepEqual(row, { last_sha256: null, last_error: null, consecutive_failures: 0 });
      await disable(id);
    }
    const id = await add('pre-ingest');
    let calls = 0;
    const stopped = await runOne(pool, { ...base, heartbeatIntervalMs: 10000, fetch: async () => bytes,
      renewLease: async () => { calls++; throw new Error('uncertain'); } });
    assert.equal(stopped.status, 'lost');
    assert.equal(stopped.sourceId, id);
    assert.equal(calls, 1);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM monitor_discoveries')).rows[0].n, 1);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM ingestion_runs')).rows[0].n, 1);
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});
