const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { createDraft, inspectDraft, transition } = require('../src/editorial');
const url = process.env.TEST_DATABASE_URL;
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
    await pool.query("UPDATE topics SET title='Alterado' WHERE section_id IN (SELECT id FROM sections WHERE opportunity_id=$1)", [id]);
    await assert.rejects(transition(pool,id,'draft','reviewed','Revisor',snap.digest),/CONTENT_CONFLICT/);
    snap = await inspectDraft(pool,id);
    await transition(pool,id,'draft','reviewed','Revisor',snap.digest);
    await assert.rejects(transition(pool,id,'draft','reviewed','Revisor',snap.digest),/STATUS_CONFLICT/);
    await assert.rejects(pool.query("UPDATE topics SET title='Não permitido' WHERE section_id IN (SELECT id FROM sections WHERE opportunity_id=$1)", [id]),/return to draft/);
    await pool.query("UPDATE ingested_pages SET text_content='mudou' WHERE run_id=$1 AND page_number=1", [run]);
    const changed = await inspectDraft(pool,id);
    await assert.rejects(transition(pool,id,'reviewed','published','Editor',changed.digest),/REVIEW_CONTENT_CONFLICT/);
    await pool.query("UPDATE ingested_pages SET text_content='Exemplo' WHERE run_id=$1 AND page_number=1", [run]);
    await transition(pool,id,'reviewed','published','Editor',snap.digest);
    assert.equal((await inspectDraft(pool,id)).status,'published');
    await transition(pool,id,'published','draft','Editor',snap.digest);
    const events = (await pool.query('SELECT from_status,to_status,content_sha256 FROM editorial_events WHERE opportunity_id=$1 ORDER BY id', [id])).rows;
    assert.deepEqual(events.map(e=>e.to_status),['reviewed','published','draft']);
    assert.ok(events.every(e=>e.content_sha256===snap.digest));
  } finally {
    if (id) {
      await pool.query("UPDATE opportunities SET status='draft' WHERE id=$1 AND status <> 'draft'", [id]);
      await pool.query('DELETE FROM editorial_events WHERE opportunity_id=$1', [id]);
      await pool.query('DELETE FROM editorial_imports WHERE opportunity_id=$1', [id]);
      await pool.query('DELETE FROM topics WHERE section_id IN (SELECT id FROM sections WHERE opportunity_id=$1)', [id]);
      await pool.query('DELETE FROM sections WHERE opportunity_id=$1', [id]);
      await pool.query('DELETE FROM opportunities WHERE id=$1', [id]);
    }
    if (run) { await pool.query('DELETE FROM ingested_pages WHERE run_id=$1', [run]); await pool.query('DELETE FROM ingestion_runs WHERE id=$1', [run]); }
    if (source) await pool.query('DELETE FROM source_documents WHERE id=$1', [source]);
    await pool.end();
  }
});
