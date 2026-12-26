'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { isolated, makeDue } = require('./fixtures/discovery-postgres');
const { UFOPA, ufopaPages, ufopaPdf, pdf } = require('./fixtures/discovery-official');
const { providers, expiration } = require('../src/search/documents');
const { searchStore } = require('../src/search/store');
const { work } = require('../src/search/worker');
const { renew } = require('../src/search/renew');

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await wait(40);
  }
  assert.fail('timed out waiting for the interest worker');
}

test('restart renews two expired interests once, sharing collection but isolating results', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 30000
}, async t => {
  const { pool } = await isolated(t);
  const searches = searchStore(pool);
  const archive = await mkdtemp(join(tmpdir(), 'radar-renew-'));
  t.after(() => rm(archive, { recursive: true, force: true }));
  const owners = [
    { uid: 'ana', term: 'Professor Efetivo', url: ufopaPdf(7) },
    { uid: 'bia', term: 'Professor Substituto', url: ufopaPdf(8) }
  ];
  const pages = ufopaPages();
  for (const { url } of owners) pages.set(url, await pdf(pages.get(url)));
  const calls = [];
  const transport = {
    async request(url) {
      calls.push(url);
      assert.ok(pages.has(url));
      return pages.get(url) === null ? null : Buffer.from(pages.get(url));
    },
    delay: async () => {}
  };
  const config = { refresh: new Set([UFOPA]), archive, transport };

  async function cycle(submit) {
    const stop = new AbortController();
    const running = work(pool, config, stop.signal);
    try {
      await until(async () => (await pool.query('SELECT 1 FROM interest_worker')).rowCount);
      if (submit) await Promise.all(owners.map(({ uid, term }) => searches.start(uid, term)));
      await until(async () => (await pool.query(
        `SELECT 1 FROM interest_searches WHERE finished_at IS NOT NULL AND ${expiration} > now()`)).rowCount === owners.length);
    } finally { stop.abort(); await running; }

    const jobs = [];
    for (const { uid, term, url } of owners) {
      const { interest, job } = await searches.latest(uid);
      assert.equal(interest, term);
      assert.equal(job.state, 'partial');
      assert.equal(job.sourcesTotal, providers.size);
      assert.equal(job.sourcesChecked, 1);
      const { items } = await searches.documents(uid, job.id, 20, 0);
      assert.deepEqual(items.map(item => item.source.url), [url]);
      const other = owners.find(owner => owner.uid !== uid);
      assert.equal(await searches.status(other.uid, job.id), null);
      assert.equal(await searches.documents(other.uid, job.id, 20, 0), null);
      jobs.push(job);
    }
    assert.deepEqual(jobs.map(job => job.sourcesCached).sort(), [0, 1]);
    return jobs;
  }

  const first = await cycle(true);
  const backoff = async () => (await pool.query(`SELECT i.retry_step,extract(epoch FROM q.valid_until-q.finished_at)::int AS seconds
    FROM saved_interests i JOIN interest_searches q ON q.id=i.last_search_id`)).rows;
  assert.deepEqual(await backoff(), Array(2).fill({ retry_step: 1, seconds: 900 }));
  assert.deepEqual(calls.slice().sort(), [...pages.keys()].sort());
  await pool.query("UPDATE interest_searches SET valid_until=now()-interval '1 minute'");
  await makeDue(pool, UFOPA);
  for (const { uid, term } of owners) {
    assert.deepEqual(await searches.latest(uid), { interest: term, job: null });
  }

  // Only the worker restarts. No client resubmits either term.
  const next = await cycle(false);
  assert.deepEqual(await backoff(), Array(2).fill({ retry_step: 2, seconds: 3600 }));
  assert.equal(new Set([...first, ...next].map(job => job.id)).size, 4);
  assert.deepEqual(calls.slice().sort(), [...pages.keys(), ...pages.keys()].sort());
  const client = await pool.connect();
  try { assert.equal(await renew(client), 0); }
  finally { client.release(); }
  assert.equal((await pool.query('SELECT 1 FROM interest_searches')).rowCount, 2);
  assert.equal((await pool.query('SELECT 1 FROM interest_documents')).rowCount, 2);
  assert.equal((await pool.query('SELECT 1 FROM ingestion_runs')).rowCount, 2);
  assert.equal((await pool.query('SELECT 1 FROM discovery_attempts')).rowCount, 2);
});
