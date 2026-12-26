'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { PDFDocument } = require('pdf-lib');
const { isolated } = require('./fixtures/discovery-postgres');
const { createApp } = require('../src/app');
const { repository } = require('../src/repository');
const { runOnce } = require('../src/discovery/worker');
const { discoveryOptions } = require('../src/discovery/server-options');
const { SOURCE, ENDPOINT, fetchSnapshot } = require('../src/discovery/olimpia');
const { archivePdf } = require('../src/ingestion/archive');
const { ingestPdf } = require('../src/ingestion/ingest');
const { createDraft, inspectDraft, transition } = require('../src/editorial/editorial');

const url = process.env.TEST_DATABASE_URL;
const sha = value => createHash('sha256').update(value).digest('hex');

test('synthetic discovery through review, PDF, manual link, separate publication and withdrawal', { skip: !url }, async t => {
  const { pool, schema } = await isolated(t);
  const repo = repository(pool);
  await repo.ready();
  const app = createApp({
    repo, verify: async token => ({ uid: 'test-' + token, radar_monitor_reviewer: token === 'reviewer' }),
    ...await discoveryOptions({ DISCOVERY_REVIEW_ENABLED: '1' }, pool)
  });
  t.after(() => app.close());
  const get = (url, token = 'reviewer') => app.inject({ url, headers: { authorization: 'Bearer ' + token } });
  const catalog = '/v1/opportunities';
  const internal = '/v1/internal/discovery';
  const list = async () => (await get(catalog, 'reader')).json().items;
  const title = 'Edital de abertura do concurso público';
  const raw = JSON.stringify([{ titulo: title, descricao: 'Somente triagem interna',
    url: 'https://unverified.example.test/nao-usar.pdf', situacao: 'Aberto' }]);
  const client = await pool.connect();
  try {
    const result = await runOnce(client, opts => fetchSnapshot({ ...opts, get: async () => raw }));
    assert.deepEqual(result, { status: 'ok', count: 1 });
  } finally { client.release(true); }
  assert.equal((await get(internal + '/coverage', 'reader')).statusCode, 403);
  const coverage = (await get(internal + '/coverage')).json();
  assert.equal(coverage.registered_sources, 7);
  assert.equal(coverage.registered_municipalities, 3);
  assert.equal(coverage.territories_with_successful_collection_in_window, 1);
  const [item] = (await get(internal + '/candidates')).json().candidates;
  assert.equal(item.classification.kind, 'opening_hint');
  assert.equal('descricao' in item, false);
  const path = internal + '/candidates/' + item.fingerprint;
  const inspect = async () => (await get(path)).json();
  const pending = await inspect();
  assert.deepEqual(pending.classification, item.classification);
  assert.deepEqual(pending.candidate.payload, JSON.parse(raw)[0]);
  assert.equal(pending.last_collection.responses[0].url, ENDPOINT);
  assert.equal(pending.last_collection.responses[0].sha256, sha(raw));
  assert.equal(pending.latest_review_event_id, null);
  assert.equal(pending.latest_editorial_link, null);
  const triage = async (from, to) => {
    const response = await app.inject({ method: 'POST', url: path + '/triage',
      headers: { authorization: 'Bearer reviewer' }, payload: { requestId: randomUUID(), from, to, reason: 'Teste interno' } });
    assert.equal(response.statusCode, 200);
    return response.json().eventId;
  };
  const reviewEventId = await triage('pending', 'reviewed');
  assert.equal((await inspect()).latest_review_event_id, reviewEventId);
  for (const table of ['monitored_sources', 'ingestion_runs', 'opportunities']) {
    assert.equal((await pool.query('SELECT 1 FROM ' + table)).rowCount, 0);
  }
  assert.deepEqual(await list(), []);

  // Simulate the operator's independent choice and verification of the document.
  const dir = await mkdtemp(join(tmpdir(), 'radar-discovery-synthetic-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Edital de teste - Analista - R$ 5000 mensais');
  pdf.addPage().drawText('Prova: 29/02/2028 - Matematica - Fracoes');
  const bytes = Buffer.from(await pdf.save());
  const archive = await archivePdf(dir, bytes);
  const pdfUrl = 'https://example.test/synthetic.pdf';
  const run = await ingestPdf(pool, pdfUrl, await readFile(archive.file));
  assert.equal(run.sha256, sha(bytes));
  const summary = {
    role: { value: 'Analista', page: 1 }, salary: { value: 'R$ 5000 mensais', page: 1 },
    examDate: { value: '2028-02-29', page: 2 }
  };
  const { id } = await createDraft(pool, run.runId, 'synthetic', {
    title, organization: 'Órgão de teste', area: 'Teste', sourcePage: 1, summary,
    sections: [{ title: 'Matemática', topics: [{ title: 'Frações', pageStart: 2, pageEnd: 2 }] }]
  });
  const draft = await inspectDraft(pool, id);
  assert.match(draft.content.pages[0].text_content, /Analista/);
  assert.match(draft.content.pages[1].text_content, /29\/02\/2028/);
  const file = join(dir, 'link.json');
  await writeFile(file, JSON.stringify({
    requestId: randomUUID(), source: SOURCE, fingerprint: item.fingerprint, reviewEventId,
    opportunityId: id, digest: draft.digest, sha256: run.sha256, url: pdfUrl, actor: 'test-operator', reason: 'Test link'
  }));
  const link = async () => {
    const result = await execFile(process.execPath, [join(__dirname, '../src/discovery/editorial-link-cli.js'), file],
      { env: { DATABASE_URL: url, PGOPTIONS: '-c search_path=' + schema, RADAR_PDF_ARCHIVE: dir }, timeout: 10000 });
    return JSON.parse(result.stdout);
  };
  const damaged = Buffer.from(bytes);
  damaged[damaged.length - 1] ^= 1;
  await writeFile(archive.file, damaged);
  await assert.rejects(link(), error => error.code === 1 && !error.stderr.includes(dir));
  assert.equal((await inspect()).latest_editorial_link, null);
  await writeFile(archive.file, bytes);
  const record = await link();
  assert.deepEqual(await link(), { id: record.id, reused: true });
  const historical = (await inspect()).latest_editorial_link;
  assert.equal(historical.review_event_id, reviewEventId);
  assert.equal(historical.run_id, run.runId);
  assert.equal(historical.source_url, pdfUrl);
  assert.equal(historical.content_sha256, draft.digest);
  assert.equal('actor' in historical || 'reason' in historical, false);
  assert.equal((await pool.query('SELECT * FROM monitored_sources')).rowCount, 0);
  const detail = () => get(catalog + '/' + id, 'reader');
  assert.equal((await detail()).statusCode, 404);
  await transition(pool, id, 'draft', 'reviewed', 'test-editor', draft.digest);
  assert.deepEqual(await list(), []);
  assert.equal((await detail()).statusCode, 404);
  await transition(pool, id, 'reviewed', 'published', 'test-publisher', draft.digest);
  assert.equal((await list()).length, 1);
  const published = (await detail()).json();
  assert.deepEqual(published.source, { url: pdfUrl, sha256: run.sha256, page: 1 });
  assert.deepEqual(published.summary, summary);
  assert.equal(published.sections[0].topics[0].title, 'Frações');
  assert.equal(published.registrationStatus, 'unknown');
  assert.doesNotMatch(JSON.stringify(published), /triagem|unverified|review_event|actor|reason|fingerprint|test-operator/);
  await transition(pool, id, 'published', 'draft', 'test-publisher', draft.digest);
  assert.equal((await detail()).statusCode, 404);
  await triage('reviewed', 'pending');
  const reopened = await inspect();
  assert.notEqual(reopened.latest_review_event_id, reviewEventId);
  assert.deepEqual(reopened.latest_editorial_link, historical);
});
