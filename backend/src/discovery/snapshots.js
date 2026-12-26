'use strict';
const { createHash } = require('node:crypto');

function queryObservations(rows, selected) {
  if (!Array.isArray(rows)) throw new Error('DISCOVERY_RESPONSE');
  if (!selected.queryUrlForYear) return [];
  return rows.flatMap(row => {
    const years = row && row.queryYears;
    if (!Array.isArray(years) || years.length < 1 || years.length > 3 ||
        new Set(years).size !== years.length ||
        years.some(y => !Number.isInteger(y) || y < 1900 || y > 2100))
      throw new Error('DISCOVERY_RESPONSE');
    return years.map(query_year => ({ fingerprint: row.fingerprint, query_year }));
  });
}

// Response hashes describe the original bytes, independently of the canonical candidate payload.
async function collect(selected, fetch, signal) {
  const responses = [];
  const rows = await fetch({
    signal,
    onResource(receipt) { responses.push(receipt); },
    onQuery(body, count, year) {
      const url = selected.queryUrlForYear ? selected.queryUrlForYear(year) : selected.endpoint;
      responses.push({
        url, query_year: year ?? null, snapshot_count: count,
        bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex')
      });
    }
  });
  return { rows, responses, observations: queryObservations(rows, selected) };
}

async function saveSnapshots(client, source, id, { rows, observations }) {
  await client.query(`INSERT INTO discovery_candidates (source, fingerprint, payload, last_observed_attempt_id)
    SELECT $1, x.fingerprint, x.payload, $3 FROM jsonb_to_recordset($2::jsonb) AS x(fingerprint text, payload jsonb)
    ON CONFLICT (source, fingerprint) DO UPDATE SET last_seen_at = now(), last_observed_attempt_id = $3`,
  [source, JSON.stringify(rows), id]);
  if (observations.length) {
    await client.query(`INSERT INTO discovery_query_observations (source, fingerprint, query_year, last_observed_attempt_id)
      SELECT $1, x.fingerprint, x.query_year, $3 FROM jsonb_to_recordset($2::jsonb) AS x(fingerprint text, query_year integer)
      ON CONFLICT (source, fingerprint, query_year) DO UPDATE SET last_seen_at = now(), last_observed_attempt_id = $3`,
    [source, JSON.stringify(observations), id]);
  }
}

module.exports = { collect, saveSnapshots };
