'use strict';
// Internal persistence only: callers must authenticate and authorize the actor.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validText(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('REVIEW_TEXT');
  return value.trim();
}
async function transition(pool, { id, requestId, actor, reason, from, to, sha256 }) {
  if (typeof id !== 'string' || !UUID.test(id) || typeof requestId !== 'string' || !UUID.test(requestId)) throw new Error('REVIEW_ID');
  if (validText(actor, 128) !== actor) throw new Error('REVIEW_ACTOR');
  reason = validText(reason, 500);
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error('REVIEW_HASH');
  if (!((from === 'pending' && ['reviewed', 'dismissed'].includes(to)) || (['reviewed', 'dismissed'].includes(from) && to === 'pending'))) throw new Error('REVIEW_TRANSITION');
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const discovery = (await db.query('SELECT id,sha256,review_state FROM monitor_discoveries WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!discovery) throw new Error('REVIEW_NOT_FOUND');
    if (discovery.sha256 !== sha256) throw new Error('REVIEW_HASH_CONFLICT');
    const prior = (await db.query('SELECT id,actor,reason,from_state,to_state,sha256 FROM monitor_review_events WHERE discovery_id=$1 AND request_id=$2', [id, requestId])).rows[0];
    if (prior) {
      if (prior.actor !== actor || prior.reason !== reason || prior.from_state !== from || prior.to_state !== to || prior.sha256 !== sha256) throw new Error('REVIEW_REQUEST_CONFLICT');
      await db.query('COMMIT');
      return { eventId: prior.id, state: prior.to_state, currentState: discovery.review_state, reused: true };
    }
    if (discovery.review_state !== from) throw new Error('REVIEW_STATE_CONFLICT');
    await db.query('UPDATE monitor_discoveries SET review_state=$2 WHERE id=$1', [id, to]);
    const event = (await db.query('INSERT INTO monitor_review_events(discovery_id,request_id,actor,reason,from_state,to_state,sha256) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [id, requestId, actor, reason, from, to, sha256])).rows[0];
    await db.query('COMMIT');
    return { eventId: event.id, state: to, currentState: to, reused: false };
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  finally { db.release(); }
}
module.exports = { transition };
