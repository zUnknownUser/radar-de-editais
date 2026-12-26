'use strict';
const { readDocuments, providers, expiration } = require('./documents');

const { admit, capacity, ownerCapacity } = require('./renew');

const activeWorker = `EXISTS (SELECT 1 FROM interest_worker
  WHERE heartbeat_at BETWEEN now() - interval '45 seconds' AND clock_timestamp())`;
const projection = `id, state, sources_total AS "sourcesTotal",
  sources_checked AS "sourcesChecked", sources_cached AS "sourcesCached",
  ${expiration} AS "expiresAt"`;

async function remember(db, uid, term, id) {
  await db.query(`INSERT INTO saved_interests(uid,term,last_search_id) VALUES($1,$2,$3)
    ON CONFLICT(uid) DO UPDATE SET term=EXCLUDED.term,last_search_id=EXCLUDED.last_search_id,
      retry_step=CASE WHEN saved_interests.term=EXCLUDED.term THEN saved_interests.retry_step ELSE 0 END,
      updated_at=clock_timestamp()`, [uid, term, id]);
}

async function enqueue(pool, uid, term) {
  const db = await pool.connect();
  try {
    return await admit(db, async () => {
      // The worker can be between sweeps when the owner resubmits an expired active job.
      await db.query(`DELETE FROM interest_searches WHERE uid=$1 AND ${expiration} <= now()`, [uid]);
      const previous = await db.query(`SELECT ${projection}, ${activeWorker} AS live FROM interest_searches
        WHERE uid=$1 AND term=$2 AND ${expiration} > now()
          AND (finished_at IS NULL OR (state IN ('complete','partial') AND finished_at > now() - interval '1 minute'))
        ORDER BY created_at DESC LIMIT 1`, [uid, term]);
      if (previous.rowCount) {
        const { live, ...row } = previous.rows[0];
        if (!live && ['queued', 'running'].includes(row.state)) return { unavailable: true };
        await remember(db, uid, term, row.id);
        return row;
      }
      const { rows: [limits] } = await db.query(`SELECT ${activeWorker} AS live,
        NOT (${capacity} AND ${ownerCapacity('$1')}) AS busy`, [uid]);
      if (!limits.live || limits.busy) {
        return limits.live ? { limited: true } : { unavailable: true };
      }
      const { rows: [created] } = await db.query(`INSERT INTO interest_searches(uid,term,sources_total)
        VALUES ($1,$2,$3) RETURNING ${projection}`, [uid, term, providers.size]);
      await remember(db, uid, term, created.id);
      return created;
    });
  } finally { db.release(); }
}

function searchStore(pool) {
  return {
    async ready() {
      await pool.query(`SELECT q.id,q.uid,q.term,q.state,q.sources_total,q.sources_checked,q.sources_cached,
        q.created_at,q.finished_at,q.valid_until,d.attempt_id,d.fingerprint,d.run_id,d.evidence,w.heartbeat_at,
        p.state,p.attempt_id,p.run_id,i.uid,i.term,i.last_search_id,i.retry_step FROM interest_searches q, interest_documents d,
        interest_worker w, discovery_preparations p, saved_interests i LIMIT 0`);
    },
    start: (uid, term) => enqueue(pool, uid, term),
    async latest(uid) {
      const { rows } = await pool.query(`SELECT i.term AS interest, j.* FROM saved_interests i
        LEFT JOIN LATERAL (SELECT ${projection} FROM interest_searches
          WHERE uid=i.uid AND id=i.last_search_id AND term=i.term AND ${expiration} > now()) j ON true
        WHERE i.uid=$1`, [uid]);
      if (!rows.length) return { interest: null, job: null };
      const { interest, ...job } = rows[0];
      return { interest, job: job.id ? job : null };
    },
    async status(uid, id) {
      const { rows } = await pool.query(`SELECT ${projection}, ${activeWorker} AS live
        FROM interest_searches WHERE uid=$1 AND id=$2 AND ${expiration} > now()`, [uid, id]);
      if (!rows.length) return null;
      const { live, ...row } = rows[0];
      if (!live && ['queued', 'running'].includes(row.state)) return { unavailable: true };
      return row;
    },
    documents: (uid, id, limit, offset) => readDocuments(pool, uid, id, limit, offset)
  };
}

module.exports = { searchStore };
