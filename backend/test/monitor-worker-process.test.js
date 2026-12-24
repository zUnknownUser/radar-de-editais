'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
const db = process.env.TEST_DATABASE_URL;
test('worker process schedules a denied source and shuts down cleanly', { skip: db !== local, timeout: 15000 }, async () => {
  const schema = 'worker_test_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString: db });
  let pool, dir, child, exited;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public` });
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-worker-test-'));
    for (const file of ['001_initial.sql', '002_ingestion.sql', '005_monitor.sql']) {
      await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
    }
    const source = await pool.query("INSERT INTO monitored_sources(url,allowed_host,enabled,interval_seconds) VALUES('https://example.org/fake.pdf','example.org',true,300) RETURNING id");
    child = spawn(process.execPath, [path.join(__dirname, '../src/monitor/monitor-worker.js')], {
      env: { ...process.env, DATABASE_URL: db, PGOPTIONS: `-c search_path=${schema},public`, RADAR_PDF_ARCHIVE: dir, RADAR_MONITOR_HOSTS: 'allowed.example' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    exited = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    let row;
    for (let i = 0; i < 100; i++) {
      row = (await pool.query('SELECT * FROM monitored_sources WHERE id=$1', [source.rows[0].id])).rows[0];
      if (row.consecutive_failures) break;
      if (child.exitCode !== null) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(row.consecutive_failures, 1, output);
    assert.equal(row.last_error, 'MONITOR_HOST_DENIED');
    assert.ok(row.next_check_at > new Date());
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM monitor_discoveries')).rows[0].n, 0);
    child.kill('SIGTERM');
    let timer;
    const result = await Promise.race([exited, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('shutdown timeout')), 3000); })]).finally(() => clearTimeout(timer));
    assert.deepEqual(result, { code: 0, signal: null }, output);
    assert.match(output, /Monitor worker started/);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    if (exited) await exited.catch(() => {});
    if (pool) await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});
