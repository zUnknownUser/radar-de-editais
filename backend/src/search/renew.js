'use strict';
const { expiration, providers } = require('./documents');

// The saved pointer (019) survives expiry. All queue admissions share the
// same short transaction lock. No portal I/O or PDF preparation inside it.
async function admit(db, operation) {
  await db.query('BEGIN');
  try {
    await db.query('SELECT pg_advisory_xact_lock(19019, 2)');
    const result = await operation();
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

const capacity = '(SELECT count(*) FROM interest_searches WHERE finished_at IS NULL) < 100';
const ownerCapacity = param => `(SELECT count(*) FROM interest_searches WHERE uid=${param} AND finished_at IS NULL) < 2
  AND (SELECT count(*) FROM interest_searches WHERE uid=${param} AND created_at > now() - interval '15 minutes') < 12`;

async function renew(db) {
  return admit(db, async () => {
    // ON DELETE SET NULL makes expired interests eligible, including a job
    // orphaned across a restart. Do not replace a live user submission.
    await db.query(`DELETE FROM interest_searches WHERE ${expiration} <= now()`);
    const result = await db.query(`WITH due AS (
      SELECT i.uid, i.term FROM saved_interests i
      WHERE i.last_search_id IS NULL AND ${ownerCapacity('i.uid')}
        AND NOT EXISTS (SELECT 1 FROM interest_searches q
          WHERE q.uid=i.uid AND q.term=i.term AND q.finished_at IS NULL)
      ORDER BY i.updated_at,i.uid
      LIMIT (SELECT GREATEST(0, 100 - count(*)) FROM interest_searches WHERE finished_at IS NULL)
      FOR UPDATE OF i
    ), jobs AS (
      INSERT INTO interest_searches(uid,term,sources_total)
      SELECT uid,term,$1 FROM due
      RETURNING id,uid,term
    )
    UPDATE saved_interests i SET last_search_id=j.id
      FROM jobs j WHERE i.uid=j.uid AND i.term=j.term AND i.last_search_id IS NULL`, [providers.size]);
    return result.rowCount;
  });
}

module.exports = { admit, capacity, ownerCapacity, renew };
