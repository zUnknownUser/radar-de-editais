'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { Pool } = require('pg');
const { linkDraft } = require('../src/discovery/editorial-link');
const { collectRecords } = require('../src/discovery/municipal-records');
const { transition: triage } = require('../src/discovery/review');
const { createDraft, inspectDraft, updateMetadata, transition } = require('../src/editorial/editorial');
const database = process.env.TEST_DATABASE_URL;

async function fixture(pool) {
  const source = 'olimpia-sp';
  const [{ fingerprint }] = collectRecords([{ titulo: 'Teste' }]);
  const url = 'https://example.org/noticia.pdf', sha256 = 'b'.repeat(64);
  await pool.query(`INSERT INTO discovery_candidates(source,fingerprint,payload)
    VALUES ($1,$2,'{"titulo":"Teste"}'), ('iguape-sp',$2,'{"titulo":"Teste"}')`, [source, fingerprint]);
  const document = (await pool.query(`INSERT INTO source_documents(url,sha256,page_count)
    VALUES ($1,$2,1) RETURNING id`, [url, sha256])).rows[0];
  const run = (await pool.query(`INSERT INTO ingestion_runs(url,sha256,extractor_version,status,source_id)
    VALUES ($1,$2,'test','complete',$3) RETURNING id`, [url, sha256, document.id])).rows[0];
  await pool.query("INSERT INTO ingested_pages VALUES ($1,1,'Teste',true)", [run.id]);
  const draft = await createDraft(pool, run.id, 'test', {
    title: 'Edital fictício', organization: 'Órgão fictício', area: 'Teste', sourcePage: 1,
    sections: [{ title: 'Teste', topics: [{ title: 'Tópico', pageStart: 1, pageEnd: 1 }] }]
  });
  const { digest } = await inspectDraft(pool, draft.id);
  const input = { source, fingerprint, requestId: randomUUID(), opportunityId: draft.id,
    reviewEventId: '9007199254740993', url, sha256, digest, actor: 'editor', reason: 'Conferido' };
  const change = (from, to) => triage(pool, { source, fingerprint, actor: 'revisor',
    reason: 'Triagem', requestId: randomUUID(), from, to });
  return { input, document, run, change };
}

function failBeforeCommit(pool, { input, document, run }) {
  return {
    async connect() {
      const db = await pool.connect();
      return {
        release: discard => db.release(discard),
        async query(sql, args) {
          if (sql !== 'COMMIT') return db.query(sql, args);
          for (const [relation, column, key] of [
            ['discovery_candidates', 'fingerprint', input.fingerprint],
            ['discovery_review_events', 'id', input.reviewEventId],
            ['opportunities', 'id', input.opportunityId], ['editorial_imports', 'opportunity_id', input.opportunityId],
            ['ingestion_runs', 'id', run.id], ['source_documents', 'id', document.id], ['ingested_pages', 'run_id', run.id]
          ]) {
            await assert.rejects(pool.query('SELECT 1 FROM ' + relation + ' WHERE ' + column + '=$1 FOR UPDATE NOWAIT',
              [key]), { code: '55P03' }, relation);
          }
          throw new Error('INTERRUPTED');
        }
      };
    }
  };
}

test('operator links exact reviewed event and draft atomically, retaining historical assertions', { skip: !database }, async () => {
  const admin = new Pool({ connectionString: database });
  const schema = 'discovery_link_' + randomUUID().replaceAll('-', '');
  let pool, created = false;
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    created = true;
    pool = new Pool({ connectionString: database, options: '-c search_path=' + schema, max: 3 });
    assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name, schema);
    const migrations = join(__dirname, '../migrations');
    for (const file of (await fs.readdir(migrations)).filter(name => /^\d+.*\.sql$/.test(name)).sort()) {
      await pool.query(await fs.readFile(join(migrations, file), 'utf8'));
    }
    await pool.query('ALTER TABLE discovery_review_events ALTER COLUMN id RESTART WITH 9007199254740993');
    const data = await fixture(pool);
    const { input, document, run, change } = data;
    const id = input.opportunityId;
    const link = (patch = {}) => linkDraft(pool, { ...input, ...patch });
    const history = async () => (await pool.query('SELECT * FROM discovery_editorial_links ORDER BY id')).rows;
    await assert.rejects(link(), /LINK_REVIEW_CONFLICT/);
    const event = await change('pending', 'reviewed');
    assert.equal(event.eventId, input.reviewEventId);
    await assert.rejects(link({ source: 'iguape-sp' }), /LINK_REVIEW_CONFLICT/);
    await assert.rejects(link({ fingerprint: 'c'.repeat(64) }), /LINK_CANDIDATE_NOT_FOUND/);
    await assert.rejects(link({ reviewEventId: '1' }), /LINK_REVIEW_CONFLICT/);
    await assert.rejects(link({ opportunityId: randomUUID() }), /NOT_FOUND/);
    await assert.rejects(link({ url: 'https://example.org/outro.pdf' }), /LINK_SOURCE_CONFLICT/);
    await assert.rejects(link({ sha256: 'c'.repeat(64) }), /LINK_SOURCE_CONFLICT/);
    await assert.rejects(link({ digest: 'd'.repeat(64) }), /LINK_CONTENT_CONFLICT/);
    await pool.query("UPDATE discovery_candidates SET payload = $1 WHERE source=$2", [{ titulo: 'Mudou' }, input.source]);
    await assert.rejects(link(), /LINK_SNAPSHOT_CONFLICT/);
    await pool.query("UPDATE discovery_candidates SET payload = $1 WHERE source=$2", [{ titulo: 'Teste' }, input.source]);
    await pool.query("UPDATE ingestion_runs SET url='https://example.org/outro.pdf'");
    await assert.rejects(link(), /SOURCE_RUN_MISMATCH/);
    await pool.query('UPDATE ingestion_runs SET url=$1', [input.url]);
    await pool.query('UPDATE ingested_pages SET page_number=2');
    await assert.rejects(link(), /PAGE_NOT_EXTRACTED/);
    await pool.query('UPDATE ingested_pages SET page_number=1');
    await assert.rejects(linkDraft(failBeforeCommit(pool, data), input), /INTERRUPTED/);
    assert.deepEqual(await history(), []);

    const pair = await Promise.all([link(), link()]);
    assert.deepEqual(pair.map(x => x.reused).sort(), [false, true]);
    const original = (await history())[0];
    assert.equal(pair[0].id, original.id);
    assert.equal(pair[1].id, original.id);
    assert.equal(original.run_id, run.id);
    assert.equal(original.document_id, document.id);
    assert.equal(original.source_url, input.url);
    assert.equal(original.source_sha256, input.sha256);
    assert.equal(original.content_sha256, input.digest);
    assert.equal(original.actor, input.actor);
    assert.equal(original.reason, input.reason);
    await assert.rejects(link({ reason: 'Alterado' }), /LINK_REQUEST_CONFLICT/);
    await assert.rejects(link({ requestId: randomUUID() }), /LINK_ALREADY_EXISTS/);
    assert.equal((await inspectDraft(pool, id)).status, 'draft');
    assert.equal((await pool.query('SELECT * FROM editorial_events')).rowCount, 0);
    assert.equal((await pool.query('SELECT * FROM monitored_sources')).rowCount, 0);

    await change('reviewed', 'pending');
    await assert.rejects(link({ requestId: randomUUID() }), /LINK_REVIEW_CONFLICT/);
    const next = await change('pending', 'reviewed');
    await assert.rejects(link({ requestId: randomUUID() }), /LINK_REVIEW_CONFLICT/);
    const current = { reviewEventId: next.eventId, requestId: randomUUID() };
    await link(current);
    const updated = await updateMetadata(pool, id, input.digest, { uf: 'SP' });
    await assert.rejects(link({ ...current, requestId: randomUUID() }), /LINK_CONTENT_CONFLICT/);
    await link({ ...current, digest: updated.digest, requestId: randomUUID() });
    await transition(pool, id, 'draft', 'reviewed', 'editor', updated.digest);
    await assert.rejects(link({ ...current, digest: updated.digest, requestId: randomUUID() }), /LINK_STATUS_CONFLICT/);
    assert.deepEqual(await link(), { id: original.id, reused: true });
    const links = await history();
    assert.deepEqual(links[0], original);
    assert.deepEqual(links.map(x => [x.review_event_id, x.content_sha256]), [
      [event.eventId, input.digest], [next.eventId, input.digest], [next.eventId, updated.digest]
    ]);
  } finally {
    try { if (pool) await pool.end(); }
    finally {
      try { if (created) await admin.query('DROP SCHEMA ' + schema + ' CASCADE'); }
      finally { await admin.end(); }
    }
  }
});
