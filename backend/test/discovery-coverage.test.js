'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Pool } = require('pg');
const { readCoverage } = require('../src/discovery/coverage');
const { selectSource, sourceNames } = require('../src/discovery/sources');
const olimpia = require('../src/discovery/olimpia');
const iguape = require('../src/discovery/iguape');
const federal = 'receita-federal-2026';
const institution = 'ufopa-pa';

test('coverage reports registered geography and observation provenance in a single read', async () => {
  const asOf = new Date('2026-01-01T00:00:00Z');
  const previous = new Date('2025-12-31T23:00:00Z');
  const hit = { query_year: 2027, snapshots: '1', first_seen_at: previous, last_seen_at: previous };
  const empty = {
    as_of: asOf, last_success_at: null, collection_succeeded_in_window: false,
    snapshots: '0', pending: '0', reviewed: '0', dismissed: '0', distinct_pdf_hashes: '0',
    first_snapshot_seen_at: null, last_snapshot_seen_at: null, observed_queries: []
  };
  const rows = [
    { ...empty, source: olimpia.SOURCE },
    {
      ...empty, source: iguape.SOURCE, last_success_at: previous, collection_succeeded_in_window: true,
      snapshots: '9007199254740993', pending: '9007199254740993',
      first_snapshot_seen_at: previous, last_snapshot_seen_at: previous, observed_queries: [hit]
    },
    { ...empty, source: federal, snapshots: '3', pending: '3', distinct_pdf_hashes: '1' },
    { ...empty, source: institution, last_success_at: previous, collection_succeeded_in_window: true },
    { ...empty, source: 'ufsm-rs' }, { ...empty, source: 'ufc-ce' }, { ...empty, source: 'jaguariaiva-pr' }
  ];
  const calls = [];
  const report = await readCoverage({ query: async (...args) => { calls.push(args); return { rows }; } });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1], [sourceNames, 24, [federal, institution, 'ufsm-rs', 'ufc-ce', 'jaguariaiva-pr']]);
  assert.equal(report.scope, 'registered_sources');
  assert.equal(report.as_of, asOf);
  assert.equal(report.window_hours, 24);
  assert.equal(report.registered_sources, 7);
  assert.equal(report.registered_territories, 7);
  assert.equal(report.registered_municipalities, 3);
  assert.equal(report.sources_with_successful_collection_in_window, 2);
  assert.equal(report.territories_with_successful_collection_in_window, 2);
  assert.equal(report.municipalities_with_successful_collection_in_window, 1);
  assert.deepEqual(report.territories.map(t => [t.scope, t.municipality, t.uf]), [
    ['municipal', 'Olímpia', 'SP'], ['municipal', 'Iguape', 'SP'],
    ['federal', null, null], ['institution', null, 'PA'], ['institution', null, 'RS'], ['institution', null, 'CE'],
    ['municipal', 'Jaguariaíva', 'PR']
  ]);
  const [a, b, c, d] = report.territories.flatMap(t => t.sources);
  assert.equal(a.endpoint, olimpia.ENDPOINT);
  assert.equal(a.last_success_at, null);
  assert.deepEqual(a.observed_queries, []);
  assert.equal(b.endpoint, iguape.BASE);
  assert.equal(b.snapshots, '9007199254740993');
  assert.deepEqual(b.observed_queries, [{ ...hit, query_url: iguape.BASE + '2027' }]);
  assert.equal('distinct_pdf_hashes' in a || 'distinct_pdf_hashes' in b, false);
  assert.equal(c.distinct_pdf_hashes, '1');
  assert.equal(c.collection_succeeded_in_window, false);
  assert.equal(d.distinct_pdf_hashes, '0');
  assert.equal(d.collection_succeeded_in_window, true);
  report.territories[0].municipality = 'changed';
  assert.equal(selectSource(olimpia.SOURCE).territory.municipality, 'Olímpia');
});

test('coverage fails on storage errors instead of reporting an empty registry', async () => {
  await assert.rejects(readCoverage({ query: async () => { throw new Error('storage'); } }), /storage/);
});

const url = process.env.TEST_DATABASE_URL;
test('coverage isolates sources, successful collections and historical hits in PostgreSQL', { skip: !url }, async () => {
  const db = new Pool({ connectionString: url, max: 1 });
  const client = await db.connect();
  const schema = 'coverage_' + randomBytes(12).toString('hex');
  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET LOCAL search_path TO "${schema}"`);
    for (const name of ['010_discovery.sql', '013_discovery_observations.sql', '014_discovery_attempts.sql']) {
      await client.query(readFileSync(join(__dirname, '../migrations', name), 'utf8'));
    }
    let report = await readCoverage(client);
    assert.equal(report.registered_sources, sourceNames.length);
    assert.equal(report.sources_with_successful_collection_in_window, 0);
    assert.ok(report.territories.every(t => t.sources.every(s => s.snapshots === '0' && s.last_success_at === null)));

    await client.query(`INSERT INTO discovery_source_status
      (source, last_attempt_at, last_success_at, consecutive_failures, next_attempt_at) VALUES
      ($1, now(), NULL, 1, now()), ($2, now(), now() - interval '25 hours', 1, now()),
      ('unregistered', now(), now(), 0, now())`, [olimpia.SOURCE, iguape.SOURCE]);
    await client.query(`INSERT INTO discovery_candidates (source, fingerprint, payload, review_state) VALUES
      ($1, repeat('a', 64), '{}', 'reviewed'), ($1, repeat('b', 64), '{}', 'dismissed'),
      ($1, repeat('c', 64), '{}', 'pending'), ('unregistered', repeat('a', 64), '{}', 'pending')`, [iguape.SOURCE]);
    await client.query(`INSERT INTO discovery_query_observations (source, fingerprint, query_year) VALUES
      ($1, repeat('a', 64), 2027), ($1, repeat('a', 64), 2026),
      ($1, repeat('b', 64), 2027), ('unregistered', repeat('a', 64), 2026)`, [iguape.SOURCE]);
    report = await readCoverage(client);
    assert.equal(report.registered_sources, sourceNames.length);
    assert.equal(report.sources_with_successful_collection_in_window, 0);
    const [a, b] = report.territories.flatMap(t => t.sources);
    assert.equal(a.snapshots, '0');
    assert.deepEqual([b.snapshots, b.pending, b.reviewed, b.dismissed], ['3', '1', '1', '1']);
    assert.deepEqual(b.observed_queries.map(hit => [hit.query_year, hit.snapshots]), [[2026, '1'], [2027, '2']]);
    assert.ok(b.first_snapshot_seen_at && b.last_snapshot_seen_at);

    // A recent success can be empty. A later failure does not erase the previous success.
    await client.query(`UPDATE discovery_source_status SET last_success_at = now() - interval '1 hour'`);
    report = await readCoverage(client);
    assert.equal(report.sources_with_successful_collection_in_window, 2);
    assert.equal(report.territories_with_successful_collection_in_window, 2);
    await client.query(`UPDATE discovery_source_status SET last_success_at = now() + interval '1 hour'`);
    assert.equal((await readCoverage(client)).sources_with_successful_collection_in_window, 0);

    await seedDocuments(client, federal);
    await seedDocuments(client, institution);
    await seedDocuments(client, olimpia.SOURCE);
    await client.query(`INSERT INTO discovery_source_status
      (source, last_attempt_at, last_success_at, next_attempt_at) VALUES
      ($1, now(), now(), now() + interval '24 hours')`, [institution]);
    report = await readCoverage(client);
    assert.equal(report.sources_with_successful_collection_in_window, 1);
    assert.equal(report.territories_with_successful_collection_in_window, 1);
    assert.equal(report.municipalities_with_successful_collection_in_window, 0);
    const bySource = new Map(report.territories.flatMap(t => t.sources.map(s => [s.source, s])));
    assert.equal('distinct_pdf_hashes' in bySource.get(olimpia.SOURCE), false);
    for (const id of [federal, institution]) {
      assert.equal(bySource.get(id).snapshots, '10');
      assert.equal(bySource.get(id).distinct_pdf_hashes, '2');
    }
  } finally {
    try { await client.query('ROLLBACK'); }
    finally { client.release(true); await db.end(); }
  }
});

async function seedDocuments(client, source) {
  const pdf = (n, hash = n, patch = {}) => ({
    url: 'https://example.test/' + n + '.pdf', sha256: hash.repeat(64), kind: 'pdf', http_status: 200, ...patch
  });
  const first = pdf('a');
  const duplicate = pdf('b', 'a');
  const second = pdf('c');
  const wrongKind = pdf('d', 'd', { kind: 'index' });
  const redirected = pdf('e', 'e', { http_status: 302 });
  const malformed = pdf('f', 'x');
  const anotherAttempt = pdf('g', '1');
  const wrongUrl = pdf('h', '3');
  const noAttempt = pdf('i', '4');
  const responses = [first, duplicate, second, wrongKind, redirected, malformed, wrongUrl, noAttempt];
  const { rows } = await client.query(`INSERT INTO discovery_attempts
      (source, state, finished_at, snapshot_count, responses)
      VALUES ($1, 'succeeded', now(), 9, $2::jsonb)
      RETURNING id`, [source, JSON.stringify(responses)]);
  await client.query(`INSERT INTO discovery_attempts
      (source, state, finished_at, snapshot_count, responses)
      VALUES ($1, 'succeeded', now(), 1, $2::jsonb)`, [source, JSON.stringify([anotherAttempt])]);
  const candidates = [
    first, duplicate, second, wrongKind, redirected, malformed, anotherAttempt,
    { ...first, sha256: '2'.repeat(64) }, { ...wrongUrl, url: first.url }, noAttempt
  ];
  for (const [i, document] of candidates.entries()) {
    const payload = { pdf_sha256: document.sha256, pdf_url: document.url };
    const attempt = document === noAttempt ? null : rows[0].id;
    await client.query(`INSERT INTO discovery_candidates (source, fingerprint, payload, last_observed_attempt_id)
      VALUES ($1, $2, $3, $4)`, [source, String(i).padStart(64, '0'), payload, attempt]);
  }
}
