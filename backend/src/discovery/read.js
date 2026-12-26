'use strict';
const { selectSource } = require('./sources');
const { readCoverage } = require('./coverage');
const { classifyCandidate } = require('./classify');
const { documentEvidence, describeDocument } = require('./official/evidence');
const STATES = new Set(['pending', 'reviewed', 'dismissed']);
const HASH = /^[0-9a-f]{64}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

// Rank before pagination. Publication day does not imply open registration.
const DOCUMENT_PRIORITY = `(CASE WHEN payload->>'selection_type' = 'public_competition' THEN '1' ELSE '0' END ||
  CASE WHEN payload->>'source_published_on' ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
       THEN replace(payload->>'source_published_on', '-', '') ELSE '00000000' END) COLLATE "C" `;

function parseCursor(cursor, state, { source, documentSource }) {
  if (typeof cursor !== 'string' || !cursor.startsWith(source + '~')) throw new Error('USAGE');
  cursor = cursor.slice(source.length + 1);
  if (cursor.length > 120) throw new Error('USAGE');
  const parts = cursor.split('~');
  const priority = documentSource ? parts.pop() : null;
  if (documentSource && !/^[01][0-9]{8}$/.test(priority)) throw new Error('USAGE');
  if (parts.length !== 3 || parts[0] !== state || !TIMESTAMP.test(parts[1]) || !HASH.test(parts[2])) throw new Error('USAGE');
  const date = new Date(parts[1]);
  if (parts[1].startsWith('0000') || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 23) !== parts[1].slice(0, 23)) throw new Error('USAGE');
  return { timestamp: parts[1], fingerprint: parts[2], priority };
}

// Keep the outcome, the potentially unfinished attempt and the queue on one MVCC snapshot.
async function status(db, { source, endpoint }) {
  const result = await db.query(`SELECT (
      SELECT json_build_object(
        'last_attempt_at', s.last_attempt_at, 'last_success_at', s.last_success_at,
        'consecutive_failures', s.consecutive_failures, 'last_error_code', s.last_error_code,
        'next_attempt_at', s.next_attempt_at,
        'latest_attempt', CASE WHEN a.id IS NOT NULL THEN json_build_object(
          'id', a.id::text, 'state', a.state, 'started_at', a.started_at, 'finished_at', a.finished_at,
          'interruption_detected_at', a.interruption_detected_at, 'error_code', a.error_code,
          'snapshot_count', a.snapshot_count, 'responses', a.responses) END)
      FROM discovery_source_status s LEFT JOIN discovery_attempts a
        ON a.source = s.source AND a.id = s.latest_attempt_id WHERE s.source = $1
    ) AS status, COALESCE(json_agg(q ORDER BY review_state), '[]') AS counts
    FROM (SELECT review_state, count(*)::int AS count FROM discovery_candidates
          WHERE source = $1 GROUP BY review_state) q`, [source]);
  return { source, endpoint, ...result.rows[0] };
}

async function list(db, selected, state = 'pending', cursor) {
  const { source, documentSource } = selected;
  if (!STATES.has(state)) throw new Error('USAGE');
  const after = cursor === undefined ? null : parseCursor(cursor, state, selected);
  const rank = documentSource ? DOCUMENT_PRIORITY + ', ' : '';
  const order = documentSource ? 'priority DESC, ' : '';
  const where = after ? ' AND ((' + rank + 'first_seen_at, fingerprint) < (' +
    (documentSource ? '$5::text, ' : '') + '$3::timestamptz, $4))' : '';
  const params = after ? [source, state, after.timestamp, after.fingerprint] : [source, state];
  if (after && documentSource) params.push(after.priority);
  const documents = documentSource ? `${DOCUMENT_PRIORITY} AS priority, payload, (SELECT a.responses FROM discovery_attempts a
    WHERE a.source = c.source AND a.id = c.last_observed_attempt_id AND a.state = 'succeeded') AS responses,` : '';
  const result = await db.query(`SELECT fingerprint, payload->>'titulo' AS titulo, ${documents}
      payload->>'situacao' AS situacao, payload->'descricao' AS descricao,
      first_seen_at, last_seen_at, review_state,
      to_char(first_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
    FROM discovery_candidates c WHERE source = $1 AND review_state = $2${where}
    ORDER BY ${order}first_seen_at DESC, fingerprint DESC LIMIT 51`, params);
  const page = result.rows.slice(0, 50);
  const last = page.at(-1);
  const suffix = documentSource && last ? '~' + last.priority : '';
  const nextCursor = result.rows.length > 50 ? `${source}~${state}~${last.cursor_time}~${last.fingerprint}${suffix}` : null;
  const candidates = page.map(({ cursor_time, priority, descricao, payload, responses, ...row }) => {
    if (!documentSource) return { ...row, classification: classifyCandidate({ ...row, descricao }) };
    const evidence = documentEvidence(selected, payload, row.fingerprint, responses);
    return { ...row, ...describeDocument(evidence) };
  });
  return { source, state, candidates, nextCursor };
}

async function inspect(db, selected, fingerprint) {
  const { source, endpoint, queryUrlForYear } = selected;
  // The preparation, source status and candidate must refer to the same observation.
  const prepared = selected.documentSource ? `(SELECT json_build_object('attempt_id',p.attempt_id::text,
      'state',p.state,'run_id',p.run_id::text,'error_code',p.error_code,'updated_at',p.updated_at)
    FROM discovery_preparations p JOIN discovery_source_status s ON s.source=p.source
    LEFT JOIN ingestion_runs r ON r.id=p.run_id
    WHERE (p.source,p.fingerprint,p.attempt_id)=(c.source,c.fingerprint,a.id)
      AND c.review_state <> 'dismissed' AND s.last_success_at=a.finished_at
      AND (p.state='failed' OR (r.status='complete' AND r.url=c.payload->>'pdf_url'
        AND r.sha256=c.payload->>'pdf_sha256')))` : 'NULL';
  const result = await db.query(`SELECT ${prepared} AS preparation, c.fingerprint, c.payload, c.first_seen_at, c.last_seen_at, c.review_state,
      (SELECT e.id::text FROM discovery_review_events e
        WHERE (e.source, e.fingerprint) = (c.source, c.fingerprint) ORDER BY e.id DESC LIMIT 1) AS latest_review_event_id,
      (SELECT json_build_object('id', l.id::text, 'review_event_id', l.review_event_id::text,
          'opportunity_id', l.opportunity_id, 'run_id', l.run_id, 'document_id', l.document_id,
          'source_url', l.source_url, 'source_sha256', l.source_sha256,
          'content_sha256', l.content_sha256, 'linked_at', l.linked_at)
        FROM discovery_editorial_links l WHERE (l.source, l.fingerprint) = (c.source, c.fingerprint)
        ORDER BY l.id DESC LIMIT 1) AS latest_editorial_link,
      CASE WHEN a.id IS NOT NULL THEN json_build_object('id', a.id::text, 'started_at', a.started_at,
        'finished_at', a.finished_at, 'responses', a.responses) END AS last_collection,
      (SELECT json_agg(json_build_object('query_year', o.query_year, 'first_seen_at', o.first_seen_at,
        'last_seen_at', o.last_seen_at, 'last_observed_attempt_id', o.last_observed_attempt_id::text)
        ORDER BY o.query_year) FROM discovery_query_observations o
        WHERE (o.source, o.fingerprint) = (c.source, c.fingerprint)) AS hits
    FROM discovery_candidates c LEFT JOIN discovery_attempts a
      ON a.source = c.source AND a.id = c.last_observed_attempt_id AND a.state = 'succeeded'
    WHERE c.source = $1 AND c.fingerprint = $2`, [source, fingerprint]);
  if (!result.rows.length) throw new Error('NOT_FOUND');
  const { preparation, latest_review_event_id, latest_editorial_link, last_collection, hits, ...candidate } = result.rows[0];
  const observations = queryUrlForYear
    ? (hits || []).map(hit => ({ ...hit, query_url: queryUrlForYear(hit.query_year) })) : [];
  // A year's response is evidence for this candidate only if it was seen in that exact batch.
  if (last_collection && queryUrlForYear) {
    const seen = observations.filter(hit => hit.last_observed_attempt_id === last_collection.id);
    last_collection.responses = last_collection.responses.filter(r => seen.some(hit => hit.query_year === r.query_year));
  }
  let description;
  if (selected.documentSource) {
    const evidence = documentEvidence(selected, candidate.payload, fingerprint, last_collection?.responses);
    if (last_collection) last_collection.responses = evidence?.responses ?? [];
    description = describeDocument(evidence);
  } else description = { classification: classifyCandidate(candidate.payload) };
  return {
    source, endpoint, candidate, observations, ...description,
    last_collection, latest_review_event_id, latest_editorial_link, preparation: description.document ? preparation ?? null : null
  };
}

async function readDiscovery(db, args, sourceName) {
  const [command, value, cursor, ...extra] = args;
  if (extra.length) throw new Error('USAGE');
  if (command === 'coverage' && args.length === 1) return readCoverage(db);
  let selected;
  try { selected = selectSource(sourceName); } catch { throw new Error('USAGE'); }
  if (command === 'status' && args.length === 1) return status(db, selected);
  if (command === 'list') return list(db, selected, value, cursor);
  if (command === 'inspect' && cursor === undefined && typeof value === 'string' && HASH.test(value))
    return inspect(db, selected, value);
  throw new Error('USAGE');
}

module.exports = { readDiscovery };
