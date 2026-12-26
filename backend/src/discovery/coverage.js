'use strict';
const { selectSource, sourceNames } = require('./sources');

const WINDOW_HOURS = 24;
const documentSources = sourceNames.filter(name => selectSource(name).documentSource);

// One database snapshot. A fingerprint can occur under multiple query years,
// so count candidates independently of their query observations.
const coverageSql = `
  SELECT statement_timestamp() AS as_of, registry.source, status.last_success_at,
    COALESCE(status.last_success_at BETWEEN statement_timestamp() - $2::int * interval '1 hour'
      AND statement_timestamp(), false) AS collection_succeeded_in_window,
    totals.*, queries.observed_queries, documents.distinct_pdf_hashes
  FROM unnest($1::text[]) WITH ORDINALITY AS registry(source, position)
  LEFT JOIN discovery_source_status status ON status.source = registry.source
  CROSS JOIN LATERAL (
    SELECT count(*)::text AS snapshots,
      (count(*) FILTER (WHERE review_state = 'pending'))::text AS pending,
      (count(*) FILTER (WHERE review_state = 'reviewed'))::text AS reviewed,
      (count(*) FILTER (WHERE review_state = 'dismissed'))::text AS dismissed,
      min(first_seen_at) AS first_snapshot_seen_at, max(last_seen_at) AS last_snapshot_seen_at
    FROM discovery_candidates WHERE source = registry.source
  ) totals
  -- Count observed bytes once per source, independently from the current schedule,
  -- triage state, titles and number of URLs containing the same document.
  CROSS JOIN LATERAL (
    SELECT count(DISTINCT c.payload->>'pdf_sha256')::text AS distinct_pdf_hashes
    FROM discovery_candidates c JOIN discovery_attempts a
      ON a.source = c.source AND a.id = c.last_observed_attempt_id AND a.state = 'succeeded'
    WHERE registry.source = ANY($3::text[]) AND c.source = registry.source
      AND jsonb_typeof(c.payload->'pdf_sha256') = 'string'
      AND c.payload->>'pdf_sha256' ~ '^[0-9a-f]{64}$'
      AND c.payload->>'pdf_url' ~ '^https://[^/]+/'
      AND a.responses @> jsonb_build_array(jsonb_build_object(
        'kind', 'pdf', 'http_status', 200,
        'url', c.payload->>'pdf_url', 'sha256', c.payload->>'pdf_sha256'))
  ) documents
  CROSS JOIN LATERAL (
    SELECT COALESCE(json_agg(hits ORDER BY query_year), '[]'::json) AS observed_queries
    FROM (
      SELECT query_year, count(*)::text AS snapshots,
        min(first_seen_at) AS first_seen_at, max(last_seen_at) AS last_seen_at
      FROM discovery_query_observations WHERE source = registry.source
      GROUP BY query_year
    ) hits
  ) queries
  ORDER BY registry.position`;

function groupByTerritory(rows) {
  const groups = new Map();
  for (const row of rows) {
    const { territory, endpoint, queryUrlForYear, documentSource } = selectSource(row.source);
    const scope = territory.scope ?? 'municipal';
    // A federal provider or an institution in a state does not cover its municipalities.
    const key = JSON.stringify([scope, territory.uf, territory.municipality]);
    if (!groups.has(key)) groups.set(key, { ...territory, scope, sources: [] });
    groups.get(key).sources.push({
      source: row.source,
      endpoint,
      last_success_at: row.last_success_at,
      collection_succeeded_in_window: row.collection_succeeded_in_window,
      snapshots: row.snapshots,
      ...(documentSource ? { distinct_pdf_hashes: row.distinct_pdf_hashes } : {}),
      pending: row.pending,
      reviewed: row.reviewed,
      dismissed: row.dismissed,
      first_snapshot_seen_at: row.first_snapshot_seen_at,
      last_snapshot_seen_at: row.last_snapshot_seen_at,
      observed_queries: queryUrlForYear
        ? row.observed_queries.map(hit => ({ ...hit, query_url: queryUrlForYear(hit.query_year) }))
        : []
    });
  }
  return [...groups.values()];
}

// The denominator is the local source registry, never all Brazilian municipalities.
async function readCoverage(db) {
  const { rows } = await db.query(coverageSql, [sourceNames, WINDOW_HOURS, documentSources]);
  const territories = groupByTerritory(rows);
  const collected = source => source.collection_succeeded_in_window;
  const collectedIn = territory => territory.sources.some(collected);
  const municipalities = territories.filter(t => t.scope === 'municipal');
  return {
    as_of: rows[0].as_of,
    scope: 'registered_sources',
    window_hours: WINDOW_HOURS,
    registered_sources: rows.length,
    sources_with_successful_collection_in_window: rows.filter(collected).length,
    registered_territories: territories.length,
    territories_with_successful_collection_in_window: territories.filter(collectedIn).length,
    registered_municipalities: municipalities.length,
    municipalities_with_successful_collection_in_window: municipalities.filter(collectedIn).length,
    territories
  };
}

module.exports = { readCoverage };
