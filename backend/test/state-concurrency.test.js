'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { repository } = require('../src/repository');
const { createApp } = require('../src/app');
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
test('versioned writes contend and HTTP scopes mock identities', { skip: db !== local }, async () => {
  const schema = `state_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: db });
  let pool, created = false;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public`, application_name: schema, max: 4 });
    for (const file of ['001_initial.sql', '002_ingestion.sql', '003_editorial.sql']) {
      await pool.query(await fs.readFile(path.join(__dirname, '../migrations', file), 'utf8'));
    }
    const source = (await pool.query("INSERT INTO source_documents(url,sha256,page_count) VALUES('https://example.org/synthetic.pdf',$1,10) RETURNING id", ['a'.repeat(64)])).rows[0].id;
    const opp = (await pool.query("INSERT INTO opportunities(title,organization,area,source_id,source_page) VALUES('Synthetic','Example','Test',$1,1) RETURNING id", [source])).rows[0].id;
    const section = (await pool.query("INSERT INTO sections(opportunity_id,title,position) VALUES($1,'Section',0) RETURNING id", [opp])).rows[0].id;
    const topic = (await pool.query("INSERT INTO topics(section_id,title,position,page_start,page_end) VALUES($1,'Topic',0,2,3) RETURNING id", [section])).rows[0].id;
    await pool.query("UPDATE opportunities SET status='reviewed',reviewed_at=now(),reviewed_by='synthetic' WHERE id=$1", [opp]);
    await pool.query("UPDATE opportunities SET status='published' WHERE id=$1", [opp]);
    const repo = repository(pool);
    for (const [kind, id] of [['favorites', opp], ['progress', topic]]) {
      const create = await Promise.all([repo.writeState(kind, 'user-a', id, true, 0), repo.writeState(kind, 'user-a', id, false, 0)]);
      assert.deepEqual(create.map(r => r.status).sort(), ['conflict', 'ok']);
      const createdRow = create.find(r => r.status === 'ok').row;
      const createConflict = create.find(r => r.status === 'conflict').row;
      assert.equal(createdRow.version, 1);
      assert.equal(createConflict.version, 1);
      assert.equal(createConflict.value, createdRow.value);
      const other = await repo.writeState(kind, 'user-b', id, true, 0);
      assert.equal(other.status, 'ok');
      const locker = await pool.connect();
      let pending;
      try {
        await locker.query('BEGIN');
        const lockSql = kind === 'favorites'
          ? 'SELECT 1 FROM favorites WHERE uid=$1 AND opportunity_id=$2 FOR UPDATE'
          : 'SELECT 1 FROM progress WHERE uid=$1 AND topic_id=$2 FOR UPDATE';
        assert.equal((await locker.query(lockSql, ['user-a', id])).rowCount, 1);
        pending = Promise.allSettled([repo.writeState(kind, 'user-a', id, true, 1), repo.writeState(kind, 'user-a', id, false, 1)]);
        const deadline = Date.now() + 5000;
        let waiting = 0;
        do {
          waiting = (await admin.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock' AND query LIKE 'UPDATE %'", [schema])).rows[0].n;
          if (waiting === 2) break;
          await new Promise(resolve => setTimeout(resolve, 25));
        } while (Date.now() < deadline);
        assert.equal(waiting, 2, 'both updates should wait on the locked row');
      } finally {
        try { await locker.query('ROLLBACK'); } finally { locker.release(); }
      }
      const outcomes = await pending;
      assert.ok(outcomes.every(r => r.status === 'fulfilled'));
      const update = outcomes.map(r => r.value);
      assert.deepEqual(update.map(r => r.status).sort(), ['conflict', 'ok']);
      const updatedRow = update.find(r => r.status === 'ok').row;
      const updateConflict = update.find(r => r.status === 'conflict').row;
      assert.equal(updatedRow.version, 2);
      assert.equal(updateConflict.version, 2);
      assert.equal(updateConflict.value, updatedRow.value);
      const a = await repo.state(kind, 'user-a', 20, 0);
      const b = await repo.state(kind, 'user-b', 20, 0);
      assert.equal(a.length, 1);
      assert.equal(b.length, 1);
      assert.equal(a[0].version, 2);
      assert.equal(a[0].value, updatedRow.value);
      assert.equal(b[0].version, 1);
      assert.equal(b[0].value, true);
    }
    const verify = async token => {
      if (token === 'a') return { uid: 'http-a' };
      if (token === 'b') return { uid: 'http-b' };
      throw Object.assign(new Error('mock invalid token'), { code: 'auth/invalid-id-token' });
    };
    const app = createApp({ repo, verify });
    try {
      const url = `/v1/me/favorites/${opp}`;
      const headersA = { authorization: 'Bearer a' }, headersB = { authorization: 'Bearer b' };
      let r = await app.inject({ method: 'PUT', url, headers: headersA, payload: { value: true, expectedVersion: 0 } });
      assert.equal(r.statusCode, 200);
      assert.equal(r.headers['cache-control'], 'no-store');
      assert.equal(r.json().version, 1);
      r = await app.inject({ method: 'PUT', url, headers: headersB, payload: { value: false, expectedVersion: 0 } });
      assert.equal(r.statusCode, 200);
      r = await app.inject({ method: 'PUT', url, headers: headersA, payload: { value: false, expectedVersion: 0 } });
      assert.equal(r.statusCode, 409);
      assert.equal(r.headers['cache-control'], 'no-store');
      assert.equal(r.json().current.version, 1);
      assert.equal(r.json().current.value, true);
      r = await app.inject({ method: 'PUT', url, headers: headersA, payload: { value: false, expectedVersion: 1, uid: 'http-b' } });
      assert.equal(r.statusCode, 400);
      for (const [headers, expected] of [[headersA, true], [headersB, false]]) {
        r = await app.inject({ method: 'GET', url: '/v1/me/favorites', headers });
        assert.equal(r.statusCode, 200);
        assert.equal(r.headers['cache-control'], 'no-store');
        assert.equal(r.json().items.length, 1);
        assert.equal(r.json().items[0].value, expected);
        assert.equal(r.json().items[0].version, 1);
      }
      r = await app.inject({ method: 'GET', url: '/v1/me/favorites', headers: { authorization: 'Bearer invalid' } });
      assert.equal(r.statusCode, 401);
      assert.equal(r.headers['cache-control'], 'no-store');
    } finally {
      await app.close();
    }
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
