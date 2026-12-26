'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { Pool } = require('pg');
const { createApp } = require('../src/app');
const { repository } = require('../src/repository');
const { createDraft, inspectDraft, transition } = require('../src/editorial/editorial');
const database = process.env.TEST_DATABASE_URL;

const role = { value: 'Analista', page: 2 };
const salary = { value: 'R$ 30,00 por hora', page: 3 };
const examDate = { value: '2028-02-29', page: 4 };
const input = {
  title: 'Exemplo', organization: 'Órgão fictício', area: 'Teste', sourcePage: 1,
  sections: [{ title: 'Disciplina', topics: [{ title: 'Tópico', pageStart: 1, pageEnd: 1 }] }],
  summary: { role, salary, examDate }
};

async function fixture(pool) {
  const document = (await pool.query(`INSERT INTO source_documents(url, sha256, page_count)
    VALUES ('https://example.test/doc.pdf', repeat('a',64), 4) RETURNING id`)).rows[0];
  const run = (await pool.query(`INSERT INTO ingestion_runs(url, sha256, extractor_version, status, source_id)
    SELECT url, sha256, 'test', 'complete', id FROM source_documents WHERE id=$1 RETURNING id`, [document.id])).rows[0];
  // Page 3 is missing and page 5 is outside the actual document.
  await pool.query(`INSERT INTO ingested_pages VALUES
    ($1,1,'Teste',true),($1,2,$2,true),($1,4,$3,true),($1,5,'Inválida',true)`, [run.id, role.value, examDate.value]);
  return run.id;
}

test('summary requires cited pages, survives review intact and only reaches published detail', { skip: !database }, async () => {
  const schema = 'summary_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString: database });
  let pool, app, created = false;
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    created = true;
    pool = new Pool({ connectionString: database, options: '-c search_path=' + schema, max: 2 });
    assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name, schema);
    const migrate = async name => pool.query(await readFile(join(__dirname, '../migrations', name), 'utf8'));
    for (const name of ['001_initial.sql', '002_ingestion.sql', '003_editorial.sql', '004_editorial_events.sql',
      '008_catalog_filters.sql', '009_catalog_search.sql']) await migrate(name);
    const repo = repository(pool);
    await assert.rejects(repo.ready(), { code: '42703' });
    await migrate('016_editorial_summary.sql');
    await repo.ready();
    const runId = await fixture(pool);
    const importSummary = (summary = input.summary) => createDraft(pool, runId, 'notice', { ...input, summary });
    await assert.rejects(importSummary(), /PAGE_NOT_EXTRACTED/);
    await assert.rejects(importSummary({ role: { ...role, page: 5 } }), /PAGE_NOT_EXTRACTED/);
    assert.equal((await pool.query('SELECT 1 FROM opportunities')).rowCount, 0);
    await pool.query('INSERT INTO ingested_pages VALUES ($1,3,$2,true)', [runId, salary.value]);
    const pair = await Promise.all([importSummary(), importSummary({ examDate, salary, role })]);
    const id = pair[0].id;
    assert.equal(pair[1].id, id);
    assert.deepEqual(pair.map(item => item.reused).sort(), [false, true]);
    await assert.rejects(importSummary({ role, salary: { ...salary, page: 1 }, examDate }), /EDITOR_KEY_CONFLICT/);
    await assert.rejects(pool.query('UPDATE opportunities SET salary_page=NULL'), { code: '23514' });
    const snapshot = await inspectDraft(pool, id);
    assert.deepEqual(snapshot.content.summary, input.summary);
    assert.deepEqual(snapshot.content.pages.map(p => p.page_number), [1, 2, 3, 4]);
    await pool.query('UPDATE opportunities SET salary_page=5');
    await assert.rejects(inspectDraft(pool, id), /PAGE_NOT_EXTRACTED/);
    await pool.query('UPDATE opportunities SET salary_page=3, role_title=$1', ['Outro']);
    await assert.rejects(transition(pool, id, 'draft', 'reviewed', 'Revisor', snapshot.digest), /CONTENT_CONFLICT/);
    await pool.query('UPDATE opportunities SET role_title=$1', [role.value]);
    assert.equal(await repo.detail(id), null);
    await assert.rejects(pool.query("UPDATE opportunities SET status='reviewed', reviewed_at=now(), reviewed_by='legacy'"),
      /requires updated reviewer/);
    await transition(pool, id, 'draft', 'reviewed', 'Revisor', snapshot.digest);
    assert.equal(await repo.detail(id), null);
    await assert.rejects(pool.query("UPDATE opportunities SET status='published'"), /requires updated reviewer/);
    await assert.rejects(pool.query('UPDATE opportunities SET exam_date_page=1'), /return to draft/);
    await pool.query('UPDATE ingested_pages SET page_number=6 WHERE page_number=3');
    await assert.rejects(transition(pool, id, 'reviewed', 'published', 'Editor', snapshot.digest), /PAGE_NOT_EXTRACTED/);
    await pool.query('UPDATE ingested_pages SET page_number=3 WHERE page_number=6');
    await transition(pool, id, 'reviewed', 'published', 'Editor', snapshot.digest);
    await assert.rejects(pool.query("UPDATE opportunities SET status='draft', role_title='Outro'"), /return to draft/);
    app = createApp({ repo, verify: async () => ({ uid: 'test' }) });
    const get = suffix => app.inject({ url: '/v1/opportunities' + suffix, headers: { authorization: 'Bearer test' } });
    const detail = (await get('/' + id)).json();
    assert.deepEqual(detail.summary, input.summary);
    assert.equal(detail.source.sha256, 'a'.repeat(64));
    assert.equal(detail.sections[0].title, 'Disciplina');
    assert.equal('role_title' in detail || 'pages' in detail || 'run_id' in detail, false);
    assert.equal('summary' in (await get('')).json().items[0], false);
    await transition(pool, id, 'published', 'draft', 'Editor', snapshot.digest);
    assert.equal((await get('/' + id)).statusCode, 404);
  } finally {
    try { if (app) await app.close(); }
    finally {
      try { if (pool) await pool.end(); }
      finally {
        try { if (created) await admin.query('DROP SCHEMA ' + schema + ' CASCADE'); }
        finally { await admin.end(); }
      }
    }
  }
});
