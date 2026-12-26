'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSnapshot } = require('../src/discovery/olimpia');
const { runOnce, work } = require('../src/discovery/worker');

test('snapshot deduplicates identical content and fingerprints are stable', () => {
  const a = { titulo: 'Concurso 1', situacao: 'Em Andamento', dataPostagem: null };
  const b = { dataPostagem: null, situacao: 'Em Andamento', titulo: 'Concurso 1' };
  const rows = parseSnapshot(JSON.stringify([a, b]));
  assert.equal(rows.length, 1);
  assert.match(rows[0].fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(rows[0].fingerprint, parseSnapshot(JSON.stringify([b]))[0].fingerprint);
  assert.notEqual(rows[0].fingerprint, parseSnapshot(JSON.stringify([{ ...a, situacao: 'Concluído' }]))[0].fingerprint);
});

test('malformed or incomplete snapshots fail closed', () => {
  for (const value of ['not json', '{}', '[]', '[null]', '[{"titulo":""}]', '[{"titulo":"ok","nested":{}}]']) {
    assert.throws(() => parseSnapshot(value), /DISCOVERY_RESPONSE/);
  }
});

const { fakeClient } = require('./fixtures/discovery-client');

test('reserve commits before fetch; snapshots and status share a separate commit', async () => {
  const db = fakeClient();
  const rows = parseSnapshot('[{"titulo":"Concurso 1"},{"titulo":"Concurso 2","descricao":"aão"}]');
  let before;
  const result = await runOnce(db, async () => { before = db.calls.length; return rows; });
  assert.deepEqual(result, { status: 'ok', count: 2 });
  assert.match(db.calls[before - 2][0], /INSERT INTO discovery_attempts/);
  assert.equal(db.calls[before - 1][0], 'COMMIT');
  const after = db.calls.slice(before);
  assert.equal(after[0][0], 'BEGIN');
  assert.match(after[1][0], /INSERT INTO discovery_candidates/);
  assert.deepEqual(JSON.parse(after[1][1][1]), rows);
  assert.match(after[2][0], /UPDATE discovery_source_status/);
  assert.equal(after[3][0], 'COMMIT');
});

test('fetch failures preserve candidates and record only a sanitized code', async () => {
  const db = fakeClient();
  const result = await runOnce(db, async () => { throw new Error('secret'); });
  assert.deepEqual(result, { status: 'failed', code: 'DISCOVERY_ERROR' });
  assert.ok(!db.calls.some(([sql]) => sql.includes('INSERT INTO discovery_candidates')));
  assert.equal(db.calls.find(([sql]) => sql.includes('UPDATE discovery_source_status'))[1][2], 'DISCOVERY_ERROR');
  assert.doesNotMatch(JSON.stringify(db.calls), /secret/);
});

test('database failure rolls back snapshots and releases lock', async () => {
  const db = fakeClient({ failOn: 'INSERT INTO discovery_candidates' });
  await assert.rejects(runOnce(db, async () => parseSnapshot('[{"titulo":"A"}]')), /db/);
  assert.deepEqual(db.calls.slice(-5).map(([sql]) => sql.split(' ')[0]), ['COMMIT', 'BEGIN', 'INSERT', 'ROLLBACK', 'SELECT']);
  assert.match(db.calls.at(-1)[0], /pg_advisory_unlock/);
});

test('worker honors persisted next-run time and shutdown', async () => {
  const controller = new AbortController();
  let runs = 0;
  const waits = [];
  const db = fakeClient({ wait: 3600000 });
  await work({ client: db, signal: controller.signal, fetch: async () => { runs++; controller.abort(); },
    delay: async ms => { waits.push(ms); controller.abort(); }, log: () => {} });
  assert.deepEqual(waits, [3600000]);
  assert.equal(runs, 0);
});

test('malformed text, unsafe JSON numbers and oversized fields are never silently rewritten', () => {
  for (const field of ['1e400', '-1e400', '9007199254740993', '"\\ud800"', '"\\u0000"', JSON.stringify('x'.repeat(455200))]) {
    assert.throws(() => parseSnapshot('[{"titulo":"Exemplo","descricao":' + field + '}]'), /DISCOVERY_RESPONSE/);
  }
});
