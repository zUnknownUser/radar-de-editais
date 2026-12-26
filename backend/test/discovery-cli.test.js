'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readDiscovery } = require('../src/discovery/read');
const { SOURCE, ENDPOINT } = require('../src/discovery/olimpia');

test('status uses bounded parameterized reads', async () => {
  const calls = [];
  const db = { query: async (...args) => { calls.push(args); return { rows: [{ status: null, counts: [] }] }; } };
  const status = await readDiscovery(db, ['status']);
  assert.equal(status.status, null);
  assert.equal(status.endpoint, ENDPOINT);
  assert.equal(calls.length, 1);
  assert.ok(calls.every(call => /^SELECT/.test(call[0]) && call[1][0] === SOURCE));
});

test('list uses state and precise keyset cursor as parameters', async () => {
  const calls = [];
  const rows = Array.from({ length: 51 }, (_, i) => ({ fingerprint: i.toString(16).padStart(64, '0'), cursor_time: '2026-12-26T12:34:56.123456Z', titulo: 'Teste' }));
  const db = { query: async (...args) => { calls.push(args); return { rows }; } };
  const page = await readDiscovery(db, ['list']);
  assert.equal(page.state, 'pending');
  assert.equal(page.candidates.length, 50);
  assert.equal(page.nextCursor, [SOURCE, 'pending', rows[49].cursor_time, rows[49].fingerprint].join('~'));
  await assert.rejects(readDiscovery(db, ['list', 'pending', page.nextCursor], 'iguape-sp'), /USAGE/);
  assert.equal('cursor_time' in page.candidates[0], false);
  assert.deepEqual(calls[0][1], [SOURCE, 'pending']);
  assert.match(calls[0][0], /ORDER BY first_seen_at DESC, fingerprint DESC LIMIT 51/);
  await readDiscovery(db, ['list', 'pending', page.nextCursor]);
  assert.deepEqual(calls[1][1], [SOURCE, 'pending', rows[49].cursor_time, rows[49].fingerprint]);
  assert.ok(calls[1][0].includes("(first_seen_at, fingerprint) <"));
});

test('inspect requires a full digest and returns the original snapshot', async () => {
  const digest = 'a'.repeat(64);
  const calls = [];
  const row = { fingerprint: digest, payload: { titulo: 'Teste' } };
  const db = { query: async (...args) => { calls.push(args); return { rows: [row] }; } };
  const result = await readDiscovery(db, ['inspect', digest]);
  assert.deepEqual(result.candidate, row);
  assert.deepEqual(calls[0][1], [SOURCE, digest]);
});

test('invalid queries fail before DB access', async () => {
  let count = 0;
  const db = { query: async () => { count++; return { rows: [] }; } };
  const hash = 'a'.repeat(64);
  const bad = [[], ['list', 'all'], ['list', 'pending', 'bad'], ['list', 'reviewed', `pending~2026-12-26T12:00:00.123456Z~${hash}`], ['list', 'pending', `pending~2026-02-30T12:00:00.123456Z~${hash}`], ['inspect', 'x'], ['status', 'extra'], ['list', 'pending', undefined, 'extra']];
  for (const args of bad) await assert.rejects(readDiscovery(db, args), /USAGE/);
  assert.equal(count, 0);
  await assert.rejects(readDiscovery(db, ['inspect', hash]), /NOT_FOUND/);
});
