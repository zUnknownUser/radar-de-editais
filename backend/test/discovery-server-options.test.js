'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { discoveryOptions } = require('../src/discovery/server-options');

test('discovery review is disabled by default and rejects ambiguous configuration', async () => {
  const pool = { query: async () => { throw new Error('unexpected query'); } };
  assert.deepEqual(await discoveryOptions({}, pool), {});
  assert.deepEqual(await discoveryOptions({ DISCOVERY_REVIEW_ENABLED: '0' }, pool), {});
  for (const flag of ['', 'true', 'yes', ' 1']) {
    await assert.rejects(discoveryOptions({ DISCOVERY_REVIEW_ENABLED: flag }, pool), /DISCOVERY_CONFIG/);
  }
});

test('opt-in preflights schema before returning bound adapters', async () => {
  const calls = [];
  const pool = { query: async (sql, params) => { calls.push({ sql, params }); return { rows: [{ status: null, counts: [] }] }; } };
  const opts = await discoveryOptions({ DISCOVERY_REVIEW_ENABLED: '1' }, pool);
  assert.equal(calls.length, 7);
  assert.match(calls[6].sql, /discovery_preparations/);
  assert.match(calls[2].sql, /discovery_attempts/);
  assert.match(calls[5].sql, /discovery_editorial_links/);
  assert.match(calls[3].sql, /discovery_query_observations/);
  assert.ok(calls.every(call => call.sql.endsWith('LIMIT 0')));
  assert.equal(typeof opts.discoveryRead, 'function');
  assert.equal(typeof opts.discoveryTransition, 'function');
  const status = await opts.discoveryRead(['status']);
  assert.equal(status.status, null);
  assert.deepEqual(status.counts, []);
  assert.equal(calls.length, 8);
  await assert.rejects(opts.discoveryTransition({}), /DISCOVERY_REVIEW_HASH/);
});

test('schema probe failure prevents activation', async () => {
  let calls = 0;
  const pool = { query: async () => { calls++; if (calls === 2) throw new Error('missing table'); } };
  await assert.rejects(discoveryOptions({ DISCOVERY_REVIEW_ENABLED: '1' }, pool), /missing table/);
  assert.equal(calls, 2);
});


test("missing observations schema prevents activation", async () => {
  const pool = { query: async sql => { if (sql.includes("discovery_query_observations")) throw new Error("missing observations"); } };
  await assert.rejects(discoveryOptions({ DISCOVERY_REVIEW_ENABLED: "1" }, pool), /missing observations/);
});
