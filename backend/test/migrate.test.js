'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { randomUUID, createHash } = require('node:crypto');
const { readdirSync, readFileSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const adminUrl = process.env.MIGRATION_TEST_ADMIN_URL;
const root = join(__dirname, '..');
const dir = join(root, 'migrations');
test('migration runner serializes, detects drift and rolls back failed migrations', { skip: !adminUrl }, async () => {
  const parsed = new URL(adminUrl);
  assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol));
  assert.equal(parsed.hostname, '127.0.0.1', 'use an isolated local PostgreSQL server');
  assert.equal(parsed.pathname, '/postgres');
  assert.equal(parsed.search, '');
  const name = 'radar_migrate_test_' + randomUUID().replaceAll('-', '');
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  let created = false;
  let db;
  try {
    await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
    created = true;
    parsed.pathname = '/' + name;
    const url = parsed.toString();
    const env = { ...process.env, DATABASE_URL: url };
    for (const key of Object.keys(env)) if (key.startsWith('PG')) delete env[key];
    const run = () => exec(process.execPath, [join(root, 'src', 'migrate.js')], { env, timeout: 30000 });
    const results = await Promise.allSettled([run(), run()]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    const applied = results.flatMap(result => result.value.stdout.split('\n').filter(line => line.startsWith('Applied ')));
    const files = readdirSync(dir).filter(name => /^\d+.*\.sql$/.test(name)).sort();
    assert.deepEqual(applied.sort(), files.map(name => 'Applied ' + name).sort());
    db = new Client({ connectionString: url });
    await db.connect();
    const expected = files.map(name => ({ name, sha256: createHash('sha256').update(readFileSync(join(dir, name), 'utf8')).digest('hex') }));
    const rows = (await db.query('SELECT name, sha256 FROM schema_migrations ORDER BY name')).rows;
    assert.deepEqual(rows, expected);
    const again = await run();
    assert.doesNotMatch(again.stdout, /Applied /);
    assert.deepEqual((await db.query('SELECT name, sha256 FROM schema_migrations ORDER BY name')).rows, rows);
    await db.query('UPDATE schema_migrations SET sha256=$1 WHERE name=$2', ['0'.repeat(64), files[0]]);
    await assert.rejects(run(), error => error.code !== 0 && /Migration changed:/.test(error.stderr));
    assert.equal((await db.query('SELECT count(*)::int AS count FROM schema_migrations')).rows[0].count, files.length);
    await db.query('UPDATE schema_migrations SET sha256=$1 WHERE name=$2', [rows[0].sha256, files[0]]);
    const fixture = mkdtempSync(join(tmpdir(), 'radar-migrate-'));
    try {
      const copiedDir = join(fixture, 'migrations');
      mkdirSync(join(fixture, 'src'));
      mkdirSync(copiedDir);
      copyFileSync(join(root, 'src', 'migrate.js'), join(fixture, 'src', 'migrate.js'));
      for (const name of files) copyFileSync(join(dir, name), join(copiedDir, name));
      const failureName = '999999_test_rollback_probe.sql';
      assert.ok(!files.includes(failureName));
      const sql = join(copiedDir, failureName);
      writeFileSync(sql, 'CREATE TABLE migration_rollback_probe (id integer); SELECT 1/0;');
      const fixtureEnv = { ...env, NODE_PATH: join(root, 'node_modules') };
      const runFixture = () => exec(process.execPath, [join(fixture, 'src', 'migrate.js')], { env: fixtureEnv, timeout: 30000 });
      await assert.rejects(runFixture(), error => error.code !== 0 && /division by zero/.test(error.stderr));
      assert.equal((await db.query("SELECT to_regclass('public.migration_rollback_probe') AS probe")).rows[0].probe, null);
      assert.equal((await db.query('SELECT 1 FROM schema_migrations WHERE name=$1', [failureName])).rowCount, 0);
      writeFileSync(sql, 'CREATE TABLE migration_rollback_probe (id integer);');
      await runFixture();
      assert.ok((await db.query("SELECT to_regclass('public.migration_rollback_probe') AS probe")).rows[0].probe);
      assert.equal((await db.query('SELECT 1 FROM schema_migrations WHERE name=$1', [failureName])).rowCount, 1);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  } finally {
    if (db) await db.end();
    if (created) await admin.query(`DROP DATABASE "${name}"`);
    await admin.end();
  }
});
