'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readdir, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { isolated, makeDue } = require('./fixtures/discovery-postgres');
const { FEDERAL, UFOPA, DOWNLOAD, ufopaPdf, federalPages, ufopaPages, offline, pdf } = require('./fixtures/discovery-official');
const { runOnce } = require('../src/discovery/worker');
const { SourceUnavailable } = require('../src/discovery/retry-after');
const { readDiscovery } = require('../src/discovery/read');
const { readCover } = require('../src/discovery/official/pdf-cover');
const { linkDraft } = require('../src/discovery/editorial-link');
const { ingestPdf } = require('../src/ingestion/ingest');
const { createDraft, inspectDraft, transition } = require('../src/editorial/editorial');
const { discoveryOptions } = require('../src/discovery/server-options');
const { repository } = require('../src/repository');
const { createApp } = require('../src/app');
const skip = !process.env.TEST_DATABASE_URL;

async function once(pool, source, fetch) {
  const client = await pool.connect();
  try { return await runOnce(client, fetch, source); }
  finally { client.release(true); }
}

test('synthetic linked PDF proceeds from source through supervised triage, draft and editorial release only', { skip }, async t => {
  const { pool } = await isolated(t);
  const archive = await mkdtemp(join(tmpdir(), 'radar-verified-test-'));
  t.after(() => rm(archive, { recursive: true, force: true }));
  const pages = federalPages();
  const text = pages.get(DOWNLOAD);
  pages.set(DOWNLOAD, await pdf(text));
  const fake = offline(FEDERAL, pages);
  const collect = () => once(pool, FEDERAL, opts => fake.fetch({ ...opts, extract: readCover, archive }));
  assert.deepEqual(await collect(), { status: 'ok', count: 1 });
  assert.equal((await collect()).status, 'waiting');
  assert.equal(fake.calls.length, 5);

  const repo = repository(pool);
  await repo.ready();
  const app = createApp({ repo, verify: async token => ({ uid: 'test', radar_monitor_reviewer: token === 'reviewer' }),
    ...await discoveryOptions({ DISCOVERY_REVIEW_ENABLED: '1' }, pool) });
  t.after(() => app.close());
  const get = (url, token = 'reviewer') => app.inject({ url, headers: { authorization: 'Bearer ' + token } });
  const internal = '/v1/internal/discovery/candidates';
  const query = '?source=' + FEDERAL;
  assert.equal((await get(internal + query, 'reader')).statusCode, 403);
  const [candidate] = (await get(internal + query)).json().candidates;
  assert.equal(candidate.classification.kind, 'opening_hint');
  const { document, fingerprint } = candidate;
  const path = internal + '/' + fingerprint;
  const inspect = async () => (await get(path + query)).json();
  assert.deepEqual((await inspect()).document, document);
  assert.equal(document.url, DOWNLOAD);
  assert.deepEqual(await readdir(archive), [document.sha256 + '.pdf']);
  const bytes = await readFile(join(archive, document.sha256 + '.pdf'));
  assert.deepEqual(bytes, pages.get(DOWNLOAD));
  for (const table of ['opportunities', 'ingestion_runs', 'monitored_sources']) {
    assert.equal((await pool.query('SELECT 1 FROM ' + table)).rowCount, 0);
  }
  const triage = await app.inject({ method: 'POST', url: path + '/triage' + query,
    headers: { authorization: 'Bearer reviewer' }, payload: {
      from: 'pending', to: 'reviewed', reason: 'Synthetic only', requestId: randomUUID()
    } });
  assert.equal(triage.statusCode, 200);
  await makeDue(pool, FEDERAL);
  assert.deepEqual(await collect(), { status: 'ok', count: 1 });
  assert.equal((await inspect()).candidate.review_state, 'reviewed');
  assert.equal((await readdir(archive)).length, 1);

  const run = await ingestPdf(pool, document.url, bytes);
  const { id } = await createDraft(pool, run.runId, 'synthetic', {
    title: 'Teste sintético', organization: 'Exemplo', area: 'Teste', sourcePage: 1,
    summary: { role: { value: 'Auditor-Fiscal', page: 1 } },
    sections: [{ title: 'Matemática', topics: [{ title: 'Frações', pageStart: 2, pageEnd: 2 }] }]
  });
  const draft = await inspectDraft(pool, id);
  const input = { requestId: randomUUID(), source: FEDERAL, fingerprint, reviewEventId: triage.json().eventId,
    opportunityId: id, digest: draft.digest, sha256: run.sha256, url: document.url, actor: 'operator', reason: 'test' };
  await assert.rejects(linkDraft(pool, { ...input, url: ufopaPdf(7) }), /LINK_SOURCE_CONFLICT/);
  await assert.rejects(linkDraft(pool, { ...input, sha256: '1'.repeat(64) }), /LINK_SOURCE_CONFLICT/);
  const linked = await linkDraft(pool, input);
  assert.equal(linked.reused, false);
  const detail = () => get('/v1/opportunities/' + id, 'reader');
  assert.equal((await detail()).statusCode, 404);
  await transition(pool, id, 'draft', 'reviewed', 'editor', draft.digest);
  assert.equal((await detail()).statusCode, 404);
  await transition(pool, id, 'reviewed', 'published', 'publisher', draft.digest);
  const released = (await detail()).json();
  assert.deepEqual(released.source, { url: document.url, sha256: document.sha256, page: 1 });
  assert.equal(released.registrationStatus, 'unknown');
  assert.deepEqual(released.summary, { role: { value: 'Auditor-Fiscal', page: 1 } });
  assert.equal(released.sections[0].topics[0].title, 'Frações');
  assert.doesNotMatch(JSON.stringify(released), /fingerprint|evidence_page|latest_review_event_id/);
  await transition(pool, id, 'published', 'draft', 'publisher', draft.digest);
  assert.equal((await detail()).statusCode, 404);

  // Same URL, new bytes. The old assertion stays historical. A new assertion is refused.
  pages.set(DOWNLOAD, await pdf(text + ' Nova versão.'));
  await makeDue(pool, FEDERAL);
  assert.deepEqual(await collect(), { status: 'ok', count: 1 });
  const [replacement] = (await get(internal + query)).json().candidates;
  assert.notEqual(replacement.document.sha256, document.sha256);
  assert.equal(replacement.review_state, 'pending');
  assert.deepEqual(await linkDraft(pool, input), { ...linked, reused: true });
  await assert.rejects(linkDraft(pool, { ...input, requestId: randomUUID() }), /LINK_SOURCE_CONFLICT/);
  assert.equal((await inspect()).latest_editorial_link.id, linked.id);
  assert.equal((await pool.query('SELECT 1 FROM monitored_sources')).rowCount, 0);
});

test('source batch rejects swapped PDF atomically, respects cooldown and isolates each receipt after recovery', { skip }, async t => {
  const { pool } = await isolated(t);
  const pages = ufopaPages();
  const temp = pages.get(ufopaPdf(8));
  pages.set(ufopaPdf(8), pages.get(ufopaPdf(7)));
  const fake = offline(UFOPA, pages);
  const collect = () => once(pool, UFOPA, fake.fetch);
  assert.deepEqual(await collect(), { status: 'failed', code: 'DISCOVERY_LINK' });
  assert.deepEqual((await readDiscovery(pool, ['list'], UFOPA)).candidates, []);
  assert.ok((await collect()).waitMs > 23 * 3600000);
  assert.equal(fake.calls.length, 4);
  await makeDue(pool, UFOPA);
  pages.set(ufopaPdf(8), temp);
  assert.deepEqual(await collect(), { status: 'ok', count: 2 });
  const { candidates } = await readDiscovery(pool, ['list'], UFOPA);
  for (const item of candidates) {
    const inspection = await readDiscovery(pool, ['inspect', item.fingerprint], UFOPA);
    assert.equal(item.classification.signals.at(-1).code, 'check_later_act');
    assert.deepEqual(inspection.document, item.document);
    const [robots, index, doc] = inspection.last_collection.responses;
    assert.equal(robots.http_status, 404);
    assert.equal(index.supported_cards, 2);
    assert.equal(doc.url, item.document.url);
    assert.equal(inspection.last_collection.responses.length, 3);
    assert.equal(doc.sha256, item.document.sha256);
  }
  assert.equal(candidates.length, 2);
  await pool.query("UPDATE discovery_attempts SET responses='[]' WHERE source=$1 AND state='succeeded'", [UFOPA]);
  const damaged = await readDiscovery(pool, ['inspect', candidates[0].fingerprint], UFOPA);
  assert.equal(damaged.document, null);
  assert.equal(damaged.classification.kind, 'uncertain');
});

test('document workers keep the host delay after rate limits and refuse concurrent collection', { skip }, async t => {
  const { pool } = await isolated(t);
  await once(pool, FEDERAL, async () => {
    await assert.rejects(once(pool, FEDERAL, async () => assert.fail('second request')), /DISCOVERY_LOCKED/);
    throw new SourceUnavailable(429, '172800');
  });
  const { status } = await readDiscovery(pool, ['status'], FEDERAL);
  assert.equal(status.last_error_code, 'DISCOVERY_RATE_LIMIT');
  assert.equal(Date.parse(status.next_attempt_at) - Date.parse(status.last_attempt_at), 172800000);
});

test('document queue ranks permanent posts then recent publications across page boundaries', { skip }, async t => {
  const { pool } = await isolated(t);
  const ids = Array.from({ length: 55 }, (_, i) => i + 1);
  const pages = ufopaPages(ids);
  const index = require('../src/discovery/sources').selectSource(UFOPA).endpoint;
  pages.set(index, pages.get(index).replace('15T13:30', '16T13:30').replace('15/12/2026', '16/12/2026'));
  assert.deepEqual(await once(pool, UFOPA, offline(UFOPA, pages).fetch), { status: 'ok', count: 55 });
  const first = await readDiscovery(pool, ['list'], UFOPA);
  assert.equal(first.candidates[0].document.url, ufopaPdf(1));
  assert.equal(first.candidates.length, 50);
  assert.equal(first.nextCursor.length <= 145, true);
  const rest = await readDiscovery(pool, ['list', 'pending', first.nextCursor], UFOPA);
  assert.equal(rest.candidates.length, 5);
  assert.equal(rest.candidates.at(-1).document.selection_type, 'temporary_selection');
  assert.equal(rest.nextCursor, null);
  assert.equal(new Set([...first.candidates, ...rest.candidates].map(c => c.fingerprint)).size, ids.length);
  await assert.rejects(readDiscovery(pool, ['list', 'pending', first.nextCursor.slice(0, -1)], UFOPA), /USAGE/);
});
