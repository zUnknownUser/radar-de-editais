'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { Pool } = require('pg');
const { listPending, show, page } = require('../src/monitor/monitor-queue');
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
test('read-only discovery queue with cursors and bounded page text', { skip: db !== local }, async () => {
  const admin = new Pool({ connectionString: db });
  const schema = 'queue_test_' + randomUUID().replaceAll('-', '');
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public` });
  try {
    for (const file of ['001_initial.sql','002_ingestion.sql','005_monitor.sql'])
      await pool.query(fs.readFileSync(path.join(__dirname, '../migrations', file), 'utf8'));
    const url = 'https://example.org/fictional.pdf';
    const source = (await pool.query('INSERT INTO monitored_sources(url,allowed_host) VALUES($1,$2) RETURNING id', [url,'example.org'])).rows[0].id;
    assert.deepEqual(await listPending(pool), { items: [], next_cursor: null });
    const ids = [];
    let firstRun, firstDoc;
    for (let i = 1; i <= 53; i++) {
      const hash = i.toString(16).padStart(64, '0');
      const doc = (await pool.query('INSERT INTO source_documents(url,sha256,page_count) VALUES($1,$2,1) RETURNING id', [url,hash])).rows[0].id;
      const run = (await pool.query("INSERT INTO ingestion_runs(url,sha256,extractor_version,status,source_id) VALUES($1,$2,'test','complete',$3) RETURNING id", [url,hash,doc])).rows[0].id;
      const id = (await pool.query('INSERT INTO monitor_discoveries(source_id,sha256,run_id,review_state) VALUES($1,$2,$3,$4) RETURNING id', [source,hash,run,i === 53 ? 'reviewed' : 'pending'])).rows[0].id;
      ids.push(id);
      if (i === 1) { firstRun = run; firstDoc = doc; }
    }
    await pool.query('INSERT INTO ingested_pages(run_id,page_number,text_content,has_text) VALUES($1,1,$2,true)', [firstRun,'x'.repeat(16385)]);
    const first = await listPending(pool);
    assert.equal(first.items.length, 50);
    assert.equal(first.next_cursor, first.items[49].id);
    const second = await listPending(pool, first.next_cursor);
    assert.equal(second.items.length, 2);
    assert.equal(second.next_cursor, null);
    assert.equal(new Set([...first.items,...second.items].map(x => x.id)).size, 52);
    assert.ok(![...first.items,...second.items].some(x => x.id === ids[52]));
    const detail = await show(pool, ids[0]);
    assert.equal(detail.run_id, firstRun);
    assert.equal(detail.document_id, firstDoc);
    assert.equal(detail.document_page_count, 1);
    assert.equal(detail.extracted_page_count, 1);
    assert.equal(detail.url, url);
    assert.equal(detail.run_url, url);
    assert.equal(detail.document_url, url);
    assert.equal(detail.sha256, detail.run_sha256);
    assert.equal(detail.sha256, detail.document_sha256);
    const extracted = await page(pool, ids[0], 1);
    assert.equal(extracted.text.length, 16384);
    assert.equal(extracted.truncated, true);
    assert.equal(await page(pool, ids[0], 2), null);
    assert.equal(await show(pool, randomUUID()), null);
    await assert.rejects(listPending(pool, 'bad'), /QUEUE_ID/);
    await assert.rejects(page(pool, ids[0], 0), /QUEUE_PAGE/);
    const env = { PATH: process.env.PATH, DATABASE_URL: db, PGOPTIONS: `-c search_path=${schema},public` };
    const cli = path.join(__dirname, '../src/monitor/monitor-queue-cli.js');
    const call = (...args) => JSON.parse(execFileSync(process.execPath, [cli,...args], { env, encoding: 'utf8' }));
    assert.equal(call('show', ids[0]).run_id, firstRun);
    assert.equal(call('page', ids[0], '1').truncated, true);
    assert.throws(() => execFileSync(process.execPath, [cli,'page',ids[0],'1e2'], { env, stdio: 'pipe' }));
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM monitor_discoveries WHERE review_state='pending'")).rows[0].n, 52);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
