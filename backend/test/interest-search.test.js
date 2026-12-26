'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { isolated } = require('./fixtures/discovery-postgres');
const { FEDERAL, UFOPA, DOWNLOAD, federalPages, pdf, ufopaPages, ufopaPdf } = require('./fixtures/discovery-official');
const { searchStore } = require('../src/search/store');
const { work, options } = require('../src/search/worker');
const { repository } = require('../src/repository');
const { createApp } = require('../src/app');

test('authenticated interest → worker → PDF citations scoped to owner, respecting cooldown and dismissal', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 20000
}, async t => {
  const { pool } = await isolated(t);
  const searches = searchStore(pool);
  await searches.ready();
  const archive = await mkdtemp(join(tmpdir(), 'radar-mvp-docs-'));
  t.after(() => rm(archive, { recursive: true, force: true }));
  const app = createApp({ repo: repository(pool), searches, verify: async uid => ({ uid }) });
  t.after(() => app.close());
  const send = async (url, uid, q) => app.inject({
    url, method: q === undefined ? 'GET' : 'POST', payload: q === undefined ? undefined : { q },
    headers: uid ? { authorization: 'Bearer ' + uid } : {}
  });
  const path = '/v1/searches';
  assert.equal((await send(path, null, 'receita')).statusCode, 401);
  assert.equal((await send(path, 'ana', '  ')).statusCode, 400);
  assert.equal((await send(path, 'ana', 'receita')).statusCode, 503);

  const pages = new Map([...federalPages(), ...ufopaPages()]);
  for (const url of [DOWNLOAD, ufopaPdf(7), ufopaPdf(8)]) pages.set(url, await pdf(pages.get(url)));
  const calls = [];
  const transport = {
    request: async url => {
      assert.ok(pages.has(url));
      calls.push(url);
      return pages.get(url) === null ? null : Buffer.from(pages.get(url));
    },
    delay: async () => {}
  };
  const controller = new AbortController();
  const config = await options({ DISCOVERY_PDF_ARCHIVE: archive, SEARCH_REFRESH_SOURCES: [FEDERAL, UFOPA].join(',') });
  const running = work(pool, { ...config, transport }, controller.signal);
  try {
    for (let i = 0; i < 100 && !(await pool.query('SELECT 1 FROM interest_worker')).rowCount; i++) await wait(20);
    async function start(q) {
      const response = await send(path, 'ana', q);
      assert.equal(response.statusCode, 200, response.payload);
      return response.json();
    }
    async function finished(job) {
      for (let i = 0; i < 150; i++) {
        const status = (await send(path + '/' + job.id, 'ana')).json();
        if (['complete', 'failed', 'partial'].includes(status.state)) return status;
        await wait(40);
      }
      assert.fail('worker did not complete the search');
    }
    const first = await start('Receita Federal');
    assert.equal((await start('Receita Federal')).id, first.id);
    const status = await finished(first);
    assert.equal(status.state, 'partial');
    assert.equal(status.sourcesTotal, 5);
    assert.equal(status.sourcesChecked, 2);
    assert.equal(status.sourcesCached, 0);
    const docs = path + '/' + first.id + '/documents';
    assert.equal((await send(docs, 'outro')).statusCode, 404);
    assert.equal((await send(path + '/' + first.id, 'outro')).statusCode, 404);
    const response = await send(docs, 'ana');
    assert.equal(response.headers['cache-control'], 'no-store');
    const { items } = response.json();
    assert.equal(items.length, 1);
    assert.equal(items[0].reviewStatus, 'unreviewed');
    assert.equal(items[0].source.url, DOWNLOAD);
    assert.equal(items[0].originUrl, DOWNLOAD.replace('@@download/file', 'view'));
    assert.match(items[0].publishedOn, /^20\d\d-\d\d-\d\d$/);
    assert.ok(Number.isFinite(Date.parse(items[0].observedAt)));
    assert.equal(items[0].evidence[0].page, 1);
    assert.match(items[0].evidence[0].value, /Auditor-Fiscal/);
    assert.doesNotMatch(response.payload, /registrationStatus|fingerprint|run_id|text_content|review_event/);
    assert.deepEqual((await send('/v1/opportunities?q=receita', 'ana')).json().items, []);
    const seen = calls.length;
    const second = await finished(await start('professor'));
    assert.equal(second.sourcesCached, 2);
    const other = path + '/' + second.id + '/documents?limit=1&offset=';
    const page = (await send(other + 0, 'ana')).json();
    assert.equal(page.items[0].source.url, ufopaPdf(7));
    assert.equal(page.items[0].laterPublication, true);
    assert.equal((await send(other + page.nextOffset, 'ana')).json().items[0].source.url, ufopaPdf(8));
    const empty = await finished(await start('TermoSemCorrespondencia'));
    assert.deepEqual((await send(path + '/' + empty.id + '/documents', 'ana')).json().items, []);
    const restored = (await send(path + '/latest', 'ana')).json();
    assert.equal(restored.job.id, empty.id);
    assert.ok(Date.parse(restored.job.expiresAt) > Date.now());
    assert.equal(restored.interest, 'TermoSemCorrespondencia');
    assert.deepEqual((await send(path + '/latest', 'outro')).json(), { interest: null, job: null });
    await pool.query("UPDATE interest_searches SET valid_until=now()-interval '1 hour' WHERE id=$1", [empty.id]);
    assert.equal((await send(path + '/' + empty.id, 'ana')).statusCode, 404);
    assert.equal((await send(path + '/' + empty.id + '/documents', 'ana')).statusCode, 404);
    await pool.query('DELETE FROM interest_searches WHERE id=$1', [empty.id]);
    assert.deepEqual((await send(path + '/latest', 'ana')).json(), { interest: restored.interest, job: null });
    assert.notEqual((await start(restored.interest)).id, empty.id);
    assert.equal(calls.length, seen);
    await pool.query("UPDATE discovery_candidates SET review_state='dismissed' WHERE source=$1", [FEDERAL]);
    assert.deepEqual((await send(docs, 'ana')).json().items, []);
  } finally { controller.abort(); await running; }
});

test('a stopped worker resumes the same owner job without replaying interrupted source requests', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 12000
}, async t => {
  const { pool } = await isolated(t);
  const searches = searchStore(pool);
  const archive = await mkdtemp(join(tmpdir(), 'radar-restart-docs-'));
  t.after(() => rm(archive, { recursive: true, force: true }));
  let requests = 0;
  const config = {
    refresh: new Set([FEDERAL]), archive,
    transport: { request: async (url, kind, { signal }) => {
      requests++;
      await wait(10000, null, { signal });
      throw new Error('unexpected retry');
    } }
  };
  const stop = new AbortController();
  const before = work(pool, config, stop.signal);
  let job;
  try {
    for (let i = 0; i < 100 && !(await pool.query('SELECT 1 FROM interest_worker')).rowCount; i++) await wait(20);
    job = await searches.start('owner', 'Auditor');
    for (let i = 0; i < 100 && !requests; i++) await wait(25);
    assert.equal(requests, 1);
    assert.equal((await searches.latest('owner')).job.state, 'running');
  } finally { stop.abort(); await before; }
  assert.equal((await searches.status('owner', job.id)).unavailable, true);
  const restart = new AbortController();
  const after = work(pool, config, restart.signal);
  try {
    let restored;
    for (let i = 0; i < 100; i++) {
      restored = await searches.latest('owner');
      if (restored.job.state !== 'running') break;
      await wait(20);
    }
    assert.equal(restored.job.id, job.id);
    assert.equal(restored.job.state, 'failed');
    assert.equal(restored.interest, 'Auditor');
    const check = await pool.query(`SELECT extract(epoch FROM valid_until-finished_at)::int AS seconds
      FROM interest_searches WHERE id=$1`, [job.id]);
    assert.equal(check.rows[0].seconds, 900);
    await pool.query("UPDATE interest_searches SET valid_until=now() - interval '1 minute'");
    const client = await pool.connect();
    try { assert.equal(await require('../src/search/renew').renew(client), 1); }
    finally { client.release(); }
    for (let i = 0; i < 150; i++) {
      restored = await searches.latest('owner');
      if (restored.job?.state === 'failed') break;
      await wait(20);
    }
    assert.notEqual(restored.job.id, job.id);
    assert.equal(restored.job.state, 'failed');
    assert.equal((await pool.query(`SELECT extract(epoch FROM valid_until-finished_at)::int AS seconds
      FROM interest_searches WHERE id=$1`, [restored.job.id])).rows[0].seconds, 3600);
    assert.equal(requests, 1);
  } finally { restart.abort(); await after; }
});
