'use strict';
const { snapshot } = require('../editorial/editorial');
const { sourceUrl } = require('../ingestion/fetch');
const { sourceNames, selectSource } = require('./sources');
const { collectRecords } = require('./municipal-records');

const { documentEvidence } = require('./official/evidence');

const FIELDS = ['source', 'fingerprint', 'reviewEventId', 'opportunityId', 'digest',
  'sha256', 'url', 'requestId', 'actor', 'reason'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;

function validateLinkInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== FIELDS.length ||
      FIELDS.some(k => !Object.hasOwn(input, k) || typeof input[k] !== 'string' ||
        !input[k].trim() || !input[k].isWellFormed() || /[\u0000-\u001f\u007f]/.test(input[k]))) {
    throw new Error('LINK_INPUT');
  }
  if (!sourceNames.includes(input.source) || !UUID.test(input.opportunityId) ||
      !UUID.test(input.requestId) || ![input.fingerprint, input.digest, input.sha256].every(x => HASH.test(x)) ||
      !/^[1-9]\d{0,18}$/.test(input.reviewEventId) || BigInt(input.reviewEventId) > 9223372036854775807n ||
      input.actor.length > 128 || input.reason.length > 500) throw new Error('LINK_INPUT');

  // Validate the literal URL reviewed by the operator, without resolving or fetching it.
  const url = input.url;
  if (url.length > 4096 || /[?#]/.test(url)) throw new Error('LINK_URL');
  try {
    if (sourceUrl(url, new URL(url).hostname).href !== url) throw new Error('LINK_URL');
  } catch { throw new Error('LINK_URL'); }
  return { ...input, opportunityId: input.opportunityId.toLowerCase(), requestId: input.requestId.toLowerCase() };
}

async function recordLink(db, input) {
  const { source, fingerprint, requestId, reviewEventId, opportunityId, digest, sha256, url, actor, reason } = input;
  // Use the same serialization point as triage. Read the latest event only after
  // acquiring the lock, so a concurrent reopen and re-review cannot be missed.
  const candidate = (await db.query(`SELECT review_state, payload, last_observed_attempt_id FROM discovery_candidates
    WHERE source=$1 AND fingerprint=$2 FOR UPDATE`, [source, fingerprint])).rows[0];
  if (!candidate) throw new Error('LINK_CANDIDATE_NOT_FOUND');

  const prior = (await db.query(`SELECT id::text, review_event_id::text, opportunity_id,
      content_sha256, source_sha256, source_url, actor, reason
    FROM discovery_editorial_links WHERE source=$1 AND fingerprint=$2 AND request_id=$3`,
    [source, fingerprint, requestId])).rows[0];
  if (prior) {
    if (prior.review_event_id !== reviewEventId || prior.opportunity_id !== opportunityId ||
        prior.content_sha256 !== digest || prior.source_sha256 !== sha256 || prior.source_url !== url ||
        prior.actor !== actor || prior.reason !== reason) throw new Error('LINK_REQUEST_CONFLICT');
    // A replay confirms only that this historical assertion was recorded.
    return { id: prior.id, reused: true };
  }

  const event = (await db.query(`SELECT id::text, to_state FROM discovery_review_events
    WHERE source=$1 AND fingerprint=$2 ORDER BY discovery_review_events.id DESC LIMIT 1 FOR SHARE`,
    [source, fingerprint])).rows[0];
  if (candidate.review_state !== 'reviewed' || event?.to_state !== 'reviewed' ||
      event.id !== reviewEventId) throw new Error('LINK_REVIEW_CONFLICT');
  // All adapters share the same canonical snapshot format.
  let actual;
  try { [actual] = collectRecords([candidate.payload]); }
  catch { throw new Error('LINK_SNAPSHOT_CONFLICT'); }
  if (actual.fingerprint !== fingerprint) throw new Error('LINK_SNAPSHOT_CONFLICT');

  const selected = selectSource(source);
  if (selected.documentSource) {
    // A past successful match must not authorize a new link after replacement
    // or disappearance. Lock in the same order as the worker's final commit.
    const observation = (await db.query(`SELECT a.responses FROM discovery_attempts a
      JOIN discovery_source_status s ON s.source = a.source AND s.last_success_at = a.finished_at
      WHERE a.source=$1 AND a.id=$2 AND a.state='succeeded' FOR SHARE OF a, s`,
      [source, candidate.last_observed_attempt_id])).rows[0];
    const evidence = documentEvidence(selected, candidate.payload, fingerprint, observation?.responses);
    if (evidence?.document.url !== url || evidence.document.sha256 !== sha256) throw new Error('LINK_SOURCE_CONFLICT');
  }

  // Reuse the same locked document, run, import, page and digest checks as the
  // editorial workflow. Keep those locks through the insert and commit.
  const draft = await snapshot(db, opportunityId);
  if (draft.status !== 'draft') throw new Error('LINK_STATUS_CONFLICT');
  if (draft.digest !== digest) throw new Error('LINK_CONTENT_CONFLICT');
  if (draft.content.url !== url || draft.content.sha256 !== sha256) throw new Error('LINK_SOURCE_CONFLICT');
  const inserted = await db.query(`INSERT INTO discovery_editorial_links
    (source, fingerprint, review_event_id, opportunity_id, run_id, document_id,
     source_url, source_sha256, content_sha256, request_id, actor, reason)
    SELECT $1, $2, $3, id, $5, source_id, $6, $7, $8, $9, $10, $11
    FROM opportunities WHERE id=$4
    ON CONFLICT (review_event_id, opportunity_id, content_sha256) DO NOTHING RETURNING id::text`,
    [source, fingerprint, reviewEventId, opportunityId, draft.content.run_id, url, sha256, digest, requestId, actor, reason]);
  if (inserted.rowCount !== 1) throw new Error('LINK_ALREADY_EXISTS');
  return { id: inserted.rows[0].id, reused: false };
}

async function linkDraft(pool, input) {
  const checked = validateLinkInput(input);
  const db = await pool.connect();
  let discard = false;
  try {
    await db.query('BEGIN');
    const result = await recordLink(db, checked);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    try { await db.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally { db.release(discard); }
}

module.exports = { linkDraft, validateLinkInput };
