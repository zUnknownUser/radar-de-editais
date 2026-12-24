'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { Pool } = require('pg');
const { PDFDocument } = require('pdf-lib');
const { runOne } = require('../src/monitor/monitor');
const { listPending, show, page } = require('../src/monitor/monitor-queue');
const { createDraft, inspectDraft, transition } = require('../src/editorial/editorial');
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
test('synthetic monitor discovery supports manual editorial handoff without automatic publication', { skip: db !== local }, async () => {
  const admin = new Pool({ connectionString: db });
  const schema = 'handoff_test_' + randomUUID().replaceAll('-', '');
  let pool, dir;
  let created = false;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    pool = new Pool({ connectionString: db, options: `-c search_path=${schema},public` });
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-handoff-test-'));
    const dirMigrations = path.join(__dirname, '..', 'migrations');
    const migrations = (await fs.readdir(dirMigrations)).filter(file => /^\d+.*\.sql$/.test(file)).sort();
    for (const file of migrations) {
      await pool.query(await fs.readFile(path.join(dirMigrations, file), 'utf8'));
    }
    const url = 'https://example.org/synthetic.pdf';
    await pool.query('INSERT INTO monitored_sources(url,allowed_host,enabled,interval_seconds) VALUES($1,$2,true,300)', [url, 'example.org']);
    const pdf = await PDFDocument.create();
    pdf.addPage().drawText('Synthetic notice for testing');
    const bytes = Buffer.from(await pdf.save());
    const result = await runOne(pool, { allowedHosts: new Set(['example.org']), archiveDir: dir, fetch: async () => bytes });
    assert.equal(result.status, 'changed');
    const queue = await listPending(pool);
    assert.equal(queue.items.length, 1);
    const detail = await show(pool, queue.items[0].id);
    const hash = createHash('sha256').update(bytes).digest('hex');
    assert.equal(detail.sha256, hash);
    assert.equal(detail.run_sha256, hash);
    assert.equal(detail.document_sha256, hash);
    assert.equal(detail.document_url, url);
    assert.equal(detail.run_status, 'complete');
    const extracted = await page(pool, detail.id, 1);
    assert.match(extracted.text, /Synthetic notice for testing/);
    assert.equal(extracted.truncated, false);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM opportunities')).rows[0].n, 0);
    const input = { title: 'Synthetic notice', organization: 'Test organization', area: 'Test',
      board: 'Test board', uf: 'DF', registrationStart: '2028-02-29', registrationEnd: '2028-03-01',
      sourcePage: 1, sections: [{ title: 'Section', topics: [{ title: 'Topic', pageStart: 1, pageEnd: 1 }] }] };
    const draft = await createDraft(pool, detail.run_id, 'fixture-editor', input);
    assert.equal(draft.reused, false);
    const replay = await createDraft(pool, detail.run_id, 'fixture-editor', input);
    assert.equal(replay.id, draft.id);
    assert.equal(replay.reused, true);
    const snapshot = await inspectDraft(pool, draft.id);
    assert.equal(snapshot.status, 'draft');
    assert.equal(snapshot.content.run_id, detail.run_id);
    assert.equal(snapshot.content.sha256, hash);
    for (const key of ['board','uf','registrationStart','registrationEnd']) assert.equal(snapshot.content[key], input[key]);
    await assert.rejects(transition(pool, draft.id, 'draft', 'published', 'fixture-reviewer', snapshot.digest), /INVALID_TRANSITION/);
    await transition(pool, draft.id, 'draft', 'reviewed', 'fixture-reviewer', snapshot.digest);
    assert.equal((await inspectDraft(pool, draft.id)).status, 'reviewed');
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM opportunities WHERE status='published'")).rows[0].n, 0);
    assert.equal((await show(pool, detail.id)).review_state, 'pending');
  } finally {
    try { if (pool) await pool.end(); }
    finally {
      try { if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`); }
      finally {
        try { await admin.end(); }
        finally { if (dir) await fs.rm(dir, { recursive: true, force: true }); }
      }
    }
  }
});
