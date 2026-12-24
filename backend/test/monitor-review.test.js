'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { transition } = require('../src/monitor/monitor-review');
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
test('review decisions are serialized, idempotent and audited without publishing', { skip: db !== local }, async () => {
  const schema = `review_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: db });
  let pool, created = false;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public` });
    for (const file of ['001_initial.sql', '002_ingestion.sql', '005_monitor.sql', '006_monitor_url_immutable.sql', '007_monitor_review_events.sql']) {
      await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
    }
    const url = 'https://example.org/test.pdf', sha256 = 'a'.repeat(64);
    const source = (await pool.query("INSERT INTO monitored_sources(url,allowed_host) VALUES($1,'example.org') RETURNING id", [url])).rows[0].id;
    const doc = (await pool.query('INSERT INTO source_documents(url,sha256,page_count) VALUES($1,$2,1) RETURNING id', [url, sha256])).rows[0].id;
    const run = (await pool.query("INSERT INTO ingestion_runs(url,sha256,extractor_version,status,source_id) VALUES($1,$2,'fixture','complete',$3) RETURNING id", [url, sha256, doc])).rows[0].id;
    const id = (await pool.query('INSERT INTO monitor_discoveries(source_id,sha256,run_id) VALUES($1,$2,$3) RETURNING id', [source, sha256, run])).rows[0].id;
    const input = { id, requestId: randomUUID(), actor: 'fixture-uid', reason: 'checked source', from: 'pending', to: 'reviewed', sha256 };
    const [one, two] = await Promise.all([transition(pool, input), transition(pool, input)]);
    assert.equal(one.eventId, two.eventId);
    assert.deepEqual([one.reused, two.reused].sort(), [false, true]);
    assert.equal(one.currentState, 'reviewed');
    assert.equal(two.currentState, 'reviewed');
    const recorded = (await pool.query('SELECT actor,reason,from_state,to_state,sha256 FROM monitor_review_events WHERE discovery_id=$1 AND request_id=$2', [id, input.requestId])).rows[0];
    assert.deepEqual(recorded, { actor: 'fixture-uid', reason: 'checked source', from_state: 'pending', to_state: 'reviewed', sha256 });
    await assert.rejects(transition(pool, { ...input, actor: 'other-uid' }), /REVIEW_REQUEST_CONFLICT/);
    await assert.rejects(transition(pool, { ...input, reason: 'different' }), /REVIEW_REQUEST_CONFLICT/);
    await assert.rejects(transition(pool, { ...input, requestId: randomUUID(), to: 'dismissed' }), /REVIEW_STATE_CONFLICT/);
    await assert.rejects(transition(pool, { ...input, requestId: randomUUID(), sha256: 'b'.repeat(64) }), /REVIEW_HASH_CONFLICT/);
    await assert.rejects(transition(pool, { ...input, id: randomUUID() }), /REVIEW_NOT_FOUND/);
    await assert.rejects(transition(pool, { ...input, actor: ' fixture-uid' }), /REVIEW_ACTOR/);
    await assert.rejects(transition(pool, { ...input, reason: 'bad\nreason' }), /REVIEW_TEXT/);
    await assert.rejects(transition(pool, { ...input, to: 'published' }), /REVIEW_TRANSITION/);
    const reopen = { ...input, requestId: randomUUID(), from: 'reviewed', to: 'pending', reason: 'reopen' };
    await transition(pool, reopen);
    const replay = await transition(pool, input);
    assert.equal(replay.reused, true);
    assert.equal(replay.state, 'reviewed');
    assert.equal(replay.currentState, 'pending');
    const dismiss = { ...input, requestId: randomUUID(), to: 'dismissed', reason: 'not relevant' };
    const competing = { ...dismiss, requestId: randomUUID(), actor: 'other-uid' };
    const outcomes = await Promise.allSettled([transition(pool, dismiss), transition(pool, competing)]);
    assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
    const rejected = outcomes.find(x => x.status === 'rejected');
    assert.match(rejected.reason.message, /REVIEW_STATE_CONFLICT/);
    await pool.query("CREATE FUNCTION reject_review_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture event failure'; END $$");
    await pool.query('CREATE TRIGGER reject_review_event BEFORE INSERT ON monitor_review_events FOR EACH ROW EXECUTE FUNCTION reject_review_event()');
    await assert.rejects(transition(pool, { ...input, requestId: randomUUID(), from: 'dismissed', to: 'pending' }), /fixture event failure/);
    assert.equal((await pool.query('SELECT review_state FROM monitor_discoveries WHERE id=$1', [id])).rows[0].review_state, 'dismissed');
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM monitor_review_events WHERE discovery_id=$1', [id])).rows[0].n, 3);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM opportunities')).rows[0].n, 0);
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
