'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { selectSource } = require('../src/discovery/sources');
const olimpia = require('../src/discovery/olimpia');
const iguape = require('../src/discovery/iguape');
const { work } = require('../src/discovery/worker');

test('source registry is fixed and fails closed', () => {
  const a = selectSource();
  const b = selectSource(iguape.SOURCE);
  assert.equal(a.source, olimpia.SOURCE);
  assert.equal(a.fetch, olimpia.fetchSnapshot);
  assert.equal(b.fetch, iguape.fetchSnapshot);
  assert.notEqual(a.source, b.source);
  assert.notEqual(a.lockId, b.lockId);
  assert.throws(() => selectSource('unknown'), /DISCOVERY_CONFIG/);
});

test('worker schedules and runs the selected source under its own lock', async () => {
  const selected = selectSource(iguape.SOURCE);
  const controller = new AbortController();
  const client = require('./fixtures/discovery-client').fakeClient();
  let result;
  await work({ client, signal: controller.signal, source: selected.source,
    fetch: async () => [{ queryYears: [2026], payload: { titulo: 'Teste' }, fingerprint: 'a'.repeat(64) }],
    log: value => { result = value; controller.abort(); } });
  assert.deepEqual(result, { status: 'ok', count: 1 });
  const firstArg = needle => client.calls.find(([sql]) => sql.includes(needle))[1][0];
  assert.equal(firstArg('pg_try_advisory_lock'), selected.lockId);
  assert.equal(firstArg('AS wait_ms'), selected.source);
  assert.equal(firstArg('INSERT INTO discovery_query_observations'), selected.source);
  assert.equal(firstArg('pg_advisory_unlock'), selected.lockId);
});
