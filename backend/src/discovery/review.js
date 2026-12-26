'use strict';

// Internal triage only. The caller must authenticate and authorize the actor.
const { selectSource } = require('./sources');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;

function cleanText(value, max, code) {
  if (typeof value !== 'string' || !value.isWellFormed() || !value.trim() || value.trim().length > max ||
      /[\u0000-\u001f\u007f]/.test(value)) throw new Error(code);
  return value.trim();
}

async function transition(pool, { source, fingerprint, requestId, actor, reason, from, to } = {}) {
  let SOURCE;
  try { SOURCE = selectSource(source).source; } catch (_) { throw new Error('DISCOVERY_REVIEW_SOURCE'); }
  if (typeof fingerprint !== 'string' || !HASH.test(fingerprint)) throw new Error('DISCOVERY_REVIEW_HASH');
  if (typeof requestId !== 'string' || !UUID.test(requestId)) throw new Error('DISCOVERY_REVIEW_ID');
  actor = cleanText(actor, 128, 'DISCOVERY_REVIEW_ACTOR');
  reason = cleanText(reason, 500, 'DISCOVERY_REVIEW_TEXT');
  if (!((from === 'pending' && ['reviewed', 'dismissed'].includes(to)) ||
        (['reviewed', 'dismissed'].includes(from) && to === 'pending')))
    throw new Error('DISCOVERY_REVIEW_TRANSITION');
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const item = (await db.query(
      'SELECT review_state FROM discovery_candidates WHERE source=$1 AND fingerprint=$2 FOR UPDATE',
      [SOURCE, fingerprint]
    )).rows[0];
    if (!item) throw new Error('DISCOVERY_REVIEW_NOT_FOUND');
    const prior = (await db.query(
      'SELECT id,actor,reason,from_state,to_state FROM discovery_review_events WHERE source=$1 AND fingerprint=$2 AND request_id=$3',
      [SOURCE, fingerprint, requestId]
    )).rows[0];
    if (prior) {
      if (prior.actor !== actor || prior.reason !== reason || prior.from_state !== from || prior.to_state !== to)
        throw new Error('DISCOVERY_REVIEW_REQUEST_CONFLICT');
      await db.query('COMMIT');
      return { eventId: prior.id, state: prior.to_state, currentState: item.review_state, reused: true };
    }
    if (item.review_state !== from) throw new Error('DISCOVERY_REVIEW_STATE_CONFLICT');
    await db.query('UPDATE discovery_candidates SET review_state=$3 WHERE source=$1 AND fingerprint=$2',
      [SOURCE, fingerprint, to]);
    const event = (await db.query(
      'INSERT INTO discovery_review_events (source,fingerprint,request_id,actor,reason,from_state,to_state) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [SOURCE, fingerprint, requestId, actor, reason, from, to]
    )).rows[0];
    await db.query('COMMIT');
    return { eventId: event.id, state: to, currentState: to, reused: false };
  } catch (err) {
    try { await db.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    db.release();
  }
}

module.exports = { transition };

