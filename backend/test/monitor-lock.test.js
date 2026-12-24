'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { claim, complete, fail, renew } = require('../src/monitor/monitor');
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
for (const kind of ['complete', 'fail', 'renew']) {
  test(`${kind} rejects a lease that expires while waiting for a row lock`, { skip: db !== local, timeout: 15000 }, async () => {
    const suffix = randomUUID().replaceAll('-', '');
    const schema = `monitor_lock_${suffix}`;
    const app = `monitor_lock_${suffix}`;
    const admin = new Pool({ connectionString: db });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const options = `-c search_path=${schema},public`;
    const pool = new Pool({ connectionString: db, options });
    const opPool = new Pool({ connectionString: db, options, application_name: app, max: 1 });
    let locker, pending, locked = false;
    try {
      for (const file of ['001_initial.sql', '002_ingestion.sql', '005_monitor.sql', '006_monitor_url_immutable.sql']) {
        await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
      }
      const id = (await pool.query("INSERT INTO monitored_sources(url,allowed_host,enabled,interval_seconds) VALUES('https://example.org/test.pdf','example.org',true,300) RETURNING id")).rows[0].id;
      const source = await claim(pool);
      assert.equal(source.id, id);
    if (kind === 'renew') {
      await pool.query("UPDATE monitored_sources SET lease_until=clock_timestamp()+interval '1 second' WHERE id=$1", [id]);
      assert.equal(await renew(pool, source), true);
      assert.equal((await pool.query("SELECT lease_until > clock_timestamp()+interval '4 minutes' AS extended FROM monitored_sources WHERE id=$1", [id])).rows[0].extended, true);
      assert.equal(await renew(pool, { ...source, lease_token: randomUUID() }), false);
      await pool.query('UPDATE monitored_sources SET enabled=false WHERE id=$1', [id]);
      assert.equal(await renew(pool, source), false);
      await pool.query("UPDATE monitored_sources SET enabled=true, lease_until=clock_timestamp()-interval '1 second' WHERE id=$1", [id]);
      assert.equal(await renew(pool, source), false);
    }
      await pool.query("UPDATE monitored_sources SET lease_until=clock_timestamp()+interval '2 seconds' WHERE id=$1", [id]);
      locker = await pool.connect();
      await locker.query('BEGIN');
      locked = true;
      await locker.query('SELECT id FROM monitored_sources WHERE id=$1 FOR UPDATE', [id]);
      pending = kind === 'complete' ? complete(opPool, source, 'a'.repeat(64), null) : kind === 'fail' ? fail(opPool, source, new Error('TEST_FAILURE')) : renew(opPool, source);
      const deadline = Date.now() + 1500;
      let blocked = false;
      while (Date.now() < deadline && !blocked) {
        blocked = (await admin.query("SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND state='active' AND wait_event_type='Lock'", [app])).rowCount === 1;
        if (!blocked) await delay(20);
      }
      assert.ok(blocked, 'operation must be blocked on the row before expiry');
      assert.equal((await pool.query('SELECT lease_until > clock_timestamp() AS valid FROM monitored_sources WHERE id=$1', [id])).rows[0].valid, true);
      await pool.query("SELECT pg_sleep(GREATEST(0, EXTRACT(EPOCH FROM lease_until-clock_timestamp()) + 0.1)) FROM monitored_sources WHERE id=$1", [id]);
      await locker.query('COMMIT');
      locked = false;
      const result = await pending;
      if (kind === 'complete' || kind === 'renew') assert.equal(result, false);
      else assert.deepEqual(result, { owned: false, code: 'MONITOR_FAILED' });
      const row = (await pool.query('SELECT * FROM monitored_sources WHERE id=$1', [id])).rows[0];
      assert.equal(row.lease_token, source.lease_token);
      assert.equal(row.last_sha256, null);
      assert.equal(row.consecutive_failures, 0);
    } finally {
      if (locker) {
        if (locked) await locker.query('ROLLBACK');
        locker.release();
      }
      if (pending) await pending.catch(() => {});
      await opPool.end();
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    }
  });
}
