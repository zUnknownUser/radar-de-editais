const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { PDFDocument } = require('pdf-lib');
const { ingestPdf } = require('../src/ingestion/ingest');
const { createDraft, inspectDraft, updateMetadata, transition } = require('../src/editorial/editorial');
const url = process.env.TEST_DATABASE_URL;

async function cleanup(pool, id, documents) {
  try {
    if (id) {
      await pool.query("UPDATE opportunities SET status='draft' WHERE id=$1 AND status <> 'draft'", [id]);
      await pool.query('DELETE FROM editorial_events WHERE opportunity_id=$1', [id]);
      await pool.query('DELETE FROM editorial_imports WHERE opportunity_id=$1', [id]);
      await pool.query('DELETE FROM topics WHERE section_id IN (SELECT id FROM sections WHERE opportunity_id=$1)', [id]);
      await pool.query('DELETE FROM sections WHERE opportunity_id=$1', [id]);
      await pool.query('DELETE FROM opportunities WHERE id=$1', [id]);
    }
    for (const { runId } of documents) if (runId) {
      await pool.query('DELETE FROM ingested_pages WHERE run_id=$1', [runId]);
      await pool.query('DELETE FROM ingestion_runs WHERE id=$1', [runId]);
    }
    for (const { sourceId } of documents) if (sourceId) {
      await pool.query('DELETE FROM source_documents WHERE id=$1', [sourceId]);
    }
  } finally { await pool.end(); }
}

test('editorial import, snapshot and explicit review gates', { skip: !url }, async () => {
  const pool = new Pool({ connectionString:url });
  let source, run, id;
  try {
    const u = `https://example.test/${randomUUID()}.pdf`;
    source = (await pool.query("INSERT INTO source_documents(url,sha256,page_count) VALUES ($1,$2,2) RETURNING id", [u,'a'.repeat(64)])).rows[0].id;
    run = (await pool.query("INSERT INTO ingestion_runs(url,sha256,extractor_version,status,source_id) VALUES ($1,$2,'test','complete',$3) RETURNING id", [u,'a'.repeat(64),source])).rows[0].id;
    await pool.query("INSERT INTO ingested_pages(run_id,page_number,text_content,has_text) VALUES ($1,1,'Exemplo',true),($1,2,'',false)", [run]);
    const input = { title:'Exemplo', organization:'gão fictício', area:'Teste', sourcePage:1, sections:[{ title:'Matéria', topics:[{ title:'Tópico', pageStart:1, pageEnd:2 }] }] };
    const results = await Promise.all([createDraft(pool,run,'key',input),createDraft(pool,run,'key',input)]);
    id = results[0].id;
    assert.equal(results[1].id,id);
    assert.deepEqual(results.map(x=>x.reused).sort(),[false,true]);
    await assert.rejects(createDraft(pool,run,'key',{...input,title:'Outro'}),/EDITOR_KEY_CONFLICT/);
    await assert.rejects(createDraft(pool,run,'bad',{...input,sourcePage:3}),/PAGE_NOT_EXTRACTED/);
    await assert.rejects(createDraft(pool,run,'bad',{...input,status:'published'}),/INVALID_FIELDS/);
    let snap = await inspectDraft(pool,id);
    assert.equal(snap.status,'draft');
    assert.equal(snap.content.pages[1].has_text,false);
    const metadata = { board:'Banca de teste', uf:'DF', registrationStart:'2028-02-29', registrationEnd:'2028-03-01' };
    const changedMetadata = await updateMetadata(pool,id,snap.digest,metadata);
    assert.deepEqual(changedMetadata.metadata, metadata);
    await assert.rejects(transition(pool,id,'draft','reviewed','Revisor',snap.digest),/CONTENT_CONFLICT/);
    snap = await inspectDraft(pool,id);
    assert.equal(snap.digest,changedMetadata.digest);
    assert.equal((await createDraft(pool,run,'key',input)).id,id);
    await assert.rejects(createDraft(pool,run,'key',{ ...input, ...metadata }),/EDITOR_KEY_CONFLICT/);
    await pool.query("UPDATE topics SET title='Alterado' WHERE section_id IN (SELECT id FROM sections WHERE opportunity_id=$1)", [id]);
    await assert.rejects(transition(pool,id,'draft','reviewed','Revisor',snap.digest),/CONTENT_CONFLICT/);
    snap = await inspectDraft(pool,id);
    await transition(pool,id,'draft','reviewed','Revisor',snap.digest);
    await assert.rejects(pool.query("UPDATE opportunities SET board=NULL WHERE id=$1", [id]),/return to draft/);
    await assert.rejects(transition(pool,id,'draft','reviewed','Revisor',snap.digest),/STATUS_CONFLICT/);
    await assert.rejects(pool.query("UPDATE topics SET title='Não permitido' WHERE section_id IN (SELECT id FROM sections WHERE opportunity_id=$1)", [id]),/return to draft/);
    await pool.query("UPDATE ingested_pages SET text_content='mudou' WHERE run_id=$1 AND page_number=1", [run]);
    const changed = await inspectDraft(pool,id);
    await assert.rejects(transition(pool,id,'reviewed','published','Editor',changed.digest),/REVIEW_CONTENT_CONFLICT/);
    await pool.query("UPDATE ingested_pages SET text_content='Exemplo' WHERE run_id=$1 AND page_number=1", [run]);
    await transition(pool,id,'reviewed','published','Editor',snap.digest);
    await assert.rejects(pool.query("UPDATE opportunities SET registration_end=NULL WHERE id=$1", [id]),/return to draft/);
    assert.equal((await inspectDraft(pool,id)).status,'published');
    await transition(pool,id,'published','draft','Editor',snap.digest);
    const events = (await pool.query('SELECT from_status,to_status,content_sha256 FROM editorial_events WHERE opportunity_id=$1 ORDER BY id', [id])).rows;
    assert.deepEqual(events.map(e=>e.to_status),['reviewed','published','draft']);
    assert.ok(events.every(e=>e.content_sha256===snap.digest));
  } finally {
    await cleanup(pool, id, [{ runId: run, sourceId: source }]);
  }
});

test('review and publication cannot mix the source or extraction of two one-page PDFs', { skip: !url }, async () => {
  const pool = new Pool({ connectionString: url, max: 2 });
  const documents = [];
  let id;
  try {
    for (const name of ['A', 'B']) {
      const pdf = await PDFDocument.create();
      pdf.addPage().drawText('Synthetic source ' + name);
      const sourceUrl = `https://example.test/${randomUUID()}.pdf`;
      const result = await ingestPdf(pool, sourceUrl, Buffer.from(await pdf.save()));
      documents.push({ ...result, sourceUrl });
    }
    const [a, b] = documents;
    assert.notEqual(a.sha256, b.sha256);
    const input = { title:'Edital A', organization:'Órgão fictício', area:'Teste', sourcePage:1,
      sections:[{ title:'Matéria', topics:[{ title:'Tópico', pageStart:1, pageEnd:1 }] }] };
    id = (await createDraft(pool, a.runId, 'key', input)).id;
    const snap = await inspectDraft(pool, id);
    assert.equal(snap.content.sha256, a.sha256);
    assert.match(snap.content.pages[0].text_content, /Synthetic source A/);
    const review = () => transition(pool, id, 'draft', 'reviewed', 'Revisor', snap.digest);
    const publish = () => transition(pool, id, 'reviewed', 'published', 'Editor', snap.digest);

    // The page numbers are valid in both documents. Only provenance distinguishes them.
    await pool.query('UPDATE opportunities SET source_id=$2 WHERE id=$1', [id, b.sourceId]);
    await assert.rejects(inspectDraft(pool, id), /SOURCE_RUN_MISMATCH/);
    await assert.rejects(createDraft(pool, a.runId, 'key', input), /SOURCE_RUN_MISMATCH/);
    await assert.rejects(review(), /SOURCE_RUN_MISMATCH/);
    await pool.query('UPDATE opportunities SET source_id=$2 WHERE id=$1', [id, a.sourceId]);
    await review();

    // Changing the extraction does not change the old content digest.
    for (const [column, previous, changed] of [
      ['source_id', a.sourceId, b.sourceId], ['url', a.sourceUrl, b.sourceUrl], ['sha256', a.sha256, b.sha256]
    ]) {
      const sql = `UPDATE ingestion_runs SET ${column}=$2 WHERE id=$1`;
      await pool.query(sql, [a.runId, changed]);
      await assert.rejects(publish(), /SOURCE_RUN_MISMATCH/);
      await pool.query(sql, [a.runId, previous]);
    }
    await pool.query("UPDATE ingestion_runs SET status='failed',source_id=NULL,error_code='TEST' WHERE id=$1", [a.runId]);
    await assert.rejects(publish(), /RUN_NOT_COMPLETE/);
    await pool.query("UPDATE ingestion_runs SET status='complete',source_id=$2,error_code=NULL WHERE id=$1", [a.runId,a.sourceId]);
    await pool.query('UPDATE ingested_pages SET page_number=2 WHERE run_id=$1', [a.runId]);
    await assert.rejects(publish(), /PAGE_NOT_EXTRACTED/);
    await pool.query('UPDATE ingested_pages SET page_number=1 WHERE run_id=$1', [a.runId]);
    assert.equal((await inspectDraft(pool, id)).status, 'reviewed');
    const events = await pool.query('SELECT to_status FROM editorial_events WHERE opportunity_id=$1', [id]);
    assert.deepEqual(events.rows, [{ to_status:'reviewed' }]);

    // A second connection must not be able to edit provenance between the checks and commit.
    const checkingPool = {
      async connect() {
        const client = await pool.connect();
        return {
          release: () => client.release(),
          async query(sql, params) {
            if (sql === 'COMMIT') {
              for (const [table, key, value] of [
                ['source_documents','id',a.sourceId], ['editorial_imports','opportunity_id',id],
                ['ingestion_runs','id',a.runId], ['ingested_pages','run_id',a.runId]
              ]) {
                await assert.rejects(pool.query(`SELECT 1 FROM ${table} WHERE ${key}=$1 FOR UPDATE NOWAIT`, [value]),
                  { code:'55P03' }, table);
              }
            }
            return client.query(sql, params);
          }
        };
      }
    };
    await transition(checkingPool, id, 'reviewed', 'published', 'Editor', snap.digest);
    assert.equal((await inspectDraft(pool, id)).status, 'published');
  } finally {
    await cleanup(pool, id, documents);
  }
});
