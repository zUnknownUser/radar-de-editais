'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { BASE, parseSnapshot, fetchSnapshot } = require('../src/discovery/iguape');
const empty = JSON.stringify({ dados: [['Nenhum registro encontrado.']] });
const record = { titulo: 'Concurso 01', numeroProcesso: 1, situacao: 'Em Andamento' };
const body = rows => JSON.stringify({ dados: rows });

test('exact empty sentinel and valid records parse; unknown shapes fail closed', () => {
  assert.deepEqual(parseSnapshot(empty), []);
  assert.equal(parseSnapshot(body([record, record])).length, 1);
  for (const bad of ['{}', '[]', '{"dados":[]}', '{"dados":[["Nenhum registro encontrado","extra"]]}', '{"dados":[["erro"]]}', 'not json', body([{}, record])]) {
    assert.throws(() => parseSnapshot(bad), /DISCOVERY_RESPONSE/);
  }
});

test('three fixed years are fetched serially with gaps and exact content deduplication', async () => {
  const calls = [];
  const get = async url => { calls.push(url); return url.endsWith('2027') ? empty : body([record]); };
  const delay = async ms => { calls.push(ms); };
  const rows = await fetchSnapshot({ now: new Date('2026-12-26T00:00:00Z'), get, delay });
  assert.deepEqual(calls, [BASE + '2025', 10000, BASE + '2026', 10000, BASE + '2027']);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].payload, record);
  assert.deepEqual(rows[0].queryYears, [2025, 2026]);
  assert.equal(rows[0].fingerprint, parseSnapshot(body([record]))[0].fingerprint);
});

test('a failed year rejects the whole snapshot and stops later requests', async () => {
  const calls = [];
  const get = async url => { calls.push(url); if (url.endsWith('2026')) throw new Error('DISCOVERY_NETWORK'); return body([record]); };
  await assert.rejects(fetchSnapshot({ now: new Date('2026-01-01T00:00:00Z'), get, delay: async () => {} }), /DISCOVERY_NETWORK/);
  assert.deepEqual(calls, [BASE + '2025', BASE + '2026']);
  await assert.rejects(fetchSnapshot({ now: new Date('invalid'), get, delay: async () => {} }), /DISCOVERY_CONFIG/);
});


test('cancellation between years prevents the next HTTPS request', async () => {
  const controller = new AbortController();
  const calls = [];
  const get = async url => { calls.push(url); return empty; };
  await assert.rejects(fetchSnapshot({ get, signal: controller.signal, delay: async () => controller.abort() }), { name: 'AbortError' });
  assert.equal(calls.length, 1);
});
