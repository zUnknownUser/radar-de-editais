'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { execFileSync } = require('node:child_process');
const { validate, register, setEnabled } = require('../src/monitor/monitor-sources');
const { claim, complete } = require('../src/monitor/monitor');
test('source registration validation', () => {
  assert.deepEqual(validate('https://example.org/file.pdf', 'example.org', 300), { url: 'https://example.org/file.pdf', host: 'example.org' });
  for (const url of ['http://example.org/a', 'https://user@example.org/a', 'https://example.org/a?key=x', 'https://example.org/a#x', 'https://example.org:444/a', 'https://127.0.0.1/a']) assert.throws(() => validate(url, 'example.org', 300));
  for (const url of ['https://example.org/a?', 'https://example.org/a#', ' https://example.org/a', 'https://example.org/a\n']) assert.throws(() => validate(url, 'example.org', 300), /SOURCE_URL/);
  assert.throws(() => validate('https://other.example/a', 'example.org', 300));
  assert.throws(() => validate('https://example.org/a', 'EXAMPLE.ORG', 300));
  for (const interval of [299, 604801, 1.5, NaN, '300']) assert.throws(() => validate('https://example.org/a', 'example.org', interval), /SOURCE_INTERVAL/);
});
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
test('disabled registration, lease invalidation and safe reactivation', { skip: db !== local }, async () => {
  const admin = new Pool({ connectionString: db });
  const schema = 'source_test_' + randomUUID().replaceAll('-', '');
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public` });
  try {
    for (const file of ['001_initial.sql','002_ingestion.sql','005_monitor.sql','006_monitor_url_immutable.sql']) await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
    const source = await register(pool, 'https://example.org/source.pdf', 'example.org', 300);
    assert.equal(source.enabled, false);
    assert.equal(await claim(pool), null);
    await assert.rejects(register(pool, 'https://example.org/source.pdf', 'example.org', 300), error => error.code === '23505');
    await assert.rejects(setEnabled(pool, randomUUID(), true), /SOURCE_NOT_FOUND/);
    await assert.rejects(setEnabled(pool, 'bad', true), /SOURCE_STATE/);
    assert.equal((await setEnabled(pool, source.id, true)).enabled, true);
    const lease = await claim(pool);
    assert.equal(lease.id, source.id);
    assert.equal((await setEnabled(pool, source.id, false)).enabled, false);
    assert.equal(await complete(pool, lease, 'a'.repeat(64), null), false);
    const row = (await pool.query('SELECT enabled,lease_token,lease_until,last_sha256 FROM monitored_sources WHERE id=$1', [source.id])).rows[0];
    assert.deepEqual(row, { enabled: false, lease_token: null, lease_until: null, last_sha256: null });
    assert.equal(await claim(pool), null);
    await setEnabled(pool, source.id, true);
    const newLease = await claim(pool);
    assert.notEqual(newLease.lease_token, lease.lease_token);
    const legacy = (await pool.query("INSERT INTO monitored_sources(url,allowed_host) VALUES('https://example.org/a?bad=x','example.org') RETURNING id")).rows[0];
    await assert.rejects(setEnabled(pool, legacy.id, true), /SOURCE_URL/);
    assert.equal((await pool.query('SELECT enabled FROM monitored_sources WHERE id=$1', [legacy.id])).rows[0].enabled, false);

    const env = { PATH: process.env.PATH, DATABASE_URL: db, PGOPTIONS: `-c search_path=${schema},public` };
    const script = path.join(__dirname, '../src/monitor/monitor-sources-cli.js');
    const call = (...args) => JSON.parse(execFileSync(process.execPath, [script, ...args], { env, encoding: 'utf8' }));
    assert.ok(call('list').some(item => item.id === source.id));
    const cliSource = call('register', 'https://example.org/cli.pdf', 'example.org', '86400');
    assert.equal(cliSource.enabled, false);
    assert.equal(call('enable', cliSource.id).enabled, true);
    assert.equal(call('disable', cliSource.id).enabled, false);
    assert.throws(() => execFileSync(process.execPath, [script, 'register', 'https://example.org/x', 'example.org', '3x'], { env, stdio: 'pipe' }));
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
