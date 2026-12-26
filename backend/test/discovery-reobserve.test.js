'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { isolated, makeDue } = require('./fixtures/discovery-postgres');
const { FEDERAL, DOWNLOAD, federalPages, offline, pdf } = require('./fixtures/discovery-official');
const { readCover } = require('../src/discovery/official/pdf-cover');
const { runOnce } = require('../src/discovery/worker');
const { readDiscovery } = require('../src/discovery/read');
const { prepareCandidate } = require('../src/discovery/prepare');
const { nextCandidate, recordFailure } = require('../src/discovery/prepare-worker');

test('a repeated snapshot requires current evidence before a preparation can be reported complete', {
  skip: !process.env.TEST_DATABASE_URL
}, async t => {
  const { pool } = await isolated(t);
  const archive = await mkdtemp(join(tmpdir(), 'radar-reobserve-'));
  t.after(() => rm(archive, { recursive: true, force: true }));
  const pages = federalPages();
  pages.set(DOWNLOAD, await pdf(pages.get(DOWNLOAD)));
  const source = offline(FEDERAL, pages);
  async function collect() {
    const client = await pool.connect();
    try {
      const result = await runOnce(client, opts => source.fetch({ ...opts, archive, extract: readCover }), FEDERAL);
      assert.equal(result.status, 'ok');
    } finally { client.release(true); }
  }
  await collect();
  const first = await nextCandidate(pool, FEDERAL);
  const inspect = () => readDiscovery(pool, ['inspect', first.fingerprint], FEDERAL);
  const run = await prepareCandidate(pool, FEDERAL, first.fingerprint, archive);
  assert.equal((await inspect()).preparation.attempt_id, first.attempt_id);
  await makeDue(pool, FEDERAL);
  await collect();
  const latest = await inspect();
  assert.notEqual(latest.last_collection.id, first.attempt_id);
  assert.equal(latest.preparation, null);
  const second = await nextCandidate(pool, FEDERAL);
  assert.equal(second.attempt_id, latest.last_collection.id);
  await recordFailure(pool, FEDERAL, second);
  assert.equal((await inspect()).preparation.state, 'failed');
  const historical = await pool.query('SELECT run_id FROM discovery_preparation_history WHERE source=$1 AND attempt_id=$2',
    [FEDERAL, first.attempt_id]);
  assert.equal(historical.rows[0].run_id, run.runId);
  assert.equal(await nextCandidate(pool, FEDERAL), null);
  const repeated = await prepareCandidate(pool, FEDERAL, first.fingerprint, archive);
  assert.equal(repeated.runId, run.runId);
  await recordFailure(pool, FEDERAL, first);
  const confirmed = await inspect();
  assert.equal(confirmed.preparation.attempt_id, confirmed.last_collection.id);
  assert.equal(confirmed.preparation.state, 'complete');
  assert.equal(await nextCandidate(pool, FEDERAL), null);
});
