'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Pool } = require('pg');
const { snapshot } = require('../src/monitor/monitor-status');
const exec = promisify(execFile);
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
test('status is a read-only aggregate snapshot, not a worker health assertion', { skip: db !== local }, async () => {
  const schema = `status_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: db });
  let pool, created = false;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`); created = true;
    pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public` });
    for (const file of ['001_initial.sql', '002_ingestion.sql', '005_monitor.sql', '006_monitor_url_immutable.sql', '007_monitor_review_events.sql']) {
      await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
    }
    let result = await snapshot(pool);
    assert.deepEqual(result.sources, { enabled: '0', disabled: '0', claimable_due: '0', active_leases: '0', expired_leases: '0', failing: '0', never_completed_check: '0', oldest_claimable_due_at: null, most_recent_completed_check_at: null });
    assert.deepEqual(result.discoveries, { pending: '0', reviewed: '0', dismissed: '0', oldest_pending_at: null });
    const rows = (await pool.query(`INSERT INTO monitored_sources(url,allowed_host,enabled,next_check_at,lease_token,lease_until,consecutive_failures,last_checked_at) VALUES
      ('https://example.org/a','example.org',true,now()-interval '2 hours',null,null,0,null),
      ('https://example.org/b','example.org',true,now()-interval '1 hour',gen_random_uuid(),now()-interval '1 minute',2,now()-interval '10 minutes'),
      ('https://example.org/c','example.org',true,now()-interval '1 hour',gen_random_uuid(),now()+interval '1 hour',0,now()-interval '20 minutes'),
      ('https://example.org/d','example.org',false,now()-interval '3 hours',null,null,3,null),
      ('https://example.org/e','example.org',true,now()+interval '1 hour',null,null,0,now()-interval '5 minutes') RETURNING id`)).rows;
    const sha = 'a'.repeat(64), url = 'https://example.org/a';
    const doc = (await pool.query('INSERT INTO source_documents(url,sha256,page_count) VALUES($1,$2,1) RETURNING id', [url, sha])).rows[0].id;
    const run = (await pool.query("INSERT INTO ingestion_runs(url,sha256,extractor_version,status,source_id) VALUES($1,$2,'fixture','complete',$3) RETURNING id", [url, sha, doc])).rows[0].id;
    await pool.query(`INSERT INTO monitor_discoveries(source_id,sha256,run_id,review_state,first_seen_at) VALUES
      ($1,$5,$6,'pending',now()-interval '2 days'), ($2,$5,$6,'pending',now()-interval '1 day'),
      ($3,$5,$6,'reviewed',now()-interval '3 days'), ($4,$5,$6,'dismissed',now()-interval '4 days')`, [rows[0].id, rows[1].id, rows[2].id, rows[3].id, sha, run]);
    result = await snapshot(pool);
    assert.deepEqual(Object.entries(result.sources).slice(0, 7), Object.entries({ enabled: '4', disabled: '1', claimable_due: '2', active_leases: '1', expired_leases: '1', failing: '1', never_completed_check: '1' }));
    assert.equal(result.discoveries.pending, '2'); assert.equal(result.discoveries.reviewed, '1'); assert.equal(result.discoveries.dismissed, '1');
    const expectedDue = (await pool.query('SELECT next_check_at FROM monitored_sources WHERE id=$1', [rows[0].id])).rows[0].next_check_at;
    const expectedChecked = (await pool.query('SELECT last_checked_at FROM monitored_sources WHERE id=$1', [rows[4].id])).rows[0].last_checked_at;
    const expectedPending = (await pool.query("SELECT first_seen_at FROM monitor_discoveries WHERE source_id=$1 AND review_state='pending'", [rows[0].id])).rows[0].first_seen_at;
    assert.equal(new Date(result.sources.oldest_claimable_due_at).getTime(), expectedDue.getTime());
    assert.equal(new Date(result.sources.most_recent_completed_check_at).getTime(), expectedChecked.getTime());
    assert.equal(new Date(result.discoveries.oldest_pending_at).getTime(), expectedPending.getTime());
    assert.ok(result.as_of >= expectedDue);
    const output = await exec(process.execPath, ['src/monitor/monitor-status-cli.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, DATABASE_URL: db, PGOPTIONS: `-c search_path=${schema},public` } });
    const json = JSON.parse(output.stdout);
    assert.equal(json.sources.claimable_due, '2'); assert.equal(json.discoveries.pending, '2');
    for (const secret of [url, sha, rows[0].id]) assert.ok(!output.stdout.includes(secret));
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM monitor_discoveries')).rows[0].n, 4);
    await assert.rejects(exec(process.execPath, ['src/monitor/monitor-status-cli.js', 'unexpected'], { cwd: path.join(__dirname, '..'), env: { ...process.env, DATABASE_URL: db } }), error => !error.stderr.includes(db) && error.stderr.includes('Status unavailable'));
    await assert.rejects(exec(process.execPath, ['src/monitor/monitor-status-cli.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, DATABASE_URL: 'postgres://private_user:secret_fake@127.0.0.1:1/no_db' } }), error => !error.stderr.includes('secret_fake') && !error.stderr.includes('private_user') && error.stderr.includes('Status unavailable'));
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
