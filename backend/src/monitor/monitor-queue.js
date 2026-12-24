'use strict';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validId(id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new Error('QUEUE_ID');
  return id;
}
async function listPending(pool, after = null) {
  if (after !== null) validId(after);
  const result = await pool.query(`
    SELECT d.id,d.source_id,d.run_id,d.sha256,d.first_seen_at,d.last_seen_at,m.url
    FROM monitor_discoveries d JOIN monitored_sources m ON m.id=d.source_id
    WHERE d.review_state='pending' AND ($1::uuid IS NULL OR d.id>$1::uuid)
    ORDER BY d.id LIMIT 51`, [after]);
  const items = result.rows.slice(0, 50);
  return { items, next_cursor: result.rows.length > 50 ? items[items.length - 1].id : null };
}
async function show(pool, id) {
  validId(id);
  const result = await pool.query(`
    SELECT d.id,d.source_id,d.run_id,d.sha256,d.review_state,d.first_seen_at,d.last_seen_at,
           m.url,r.status AS run_status,r.extractor_version,r.source_id AS document_id,
           r.url AS run_url,r.sha256 AS run_sha256,sd.url AS document_url,sd.sha256 AS document_sha256,
           sd.page_count AS document_page_count,
           (SELECT count(*)::int FROM ingested_pages p WHERE p.run_id=d.run_id) AS extracted_page_count
    FROM monitor_discoveries d JOIN monitored_sources m ON m.id=d.source_id
    JOIN ingestion_runs r ON r.id=d.run_id LEFT JOIN source_documents sd ON sd.id=r.source_id WHERE d.id=$1`, [id]);
  return result.rows[0] || null;
}
async function page(pool, id, number) {
  validId(id);
  if (!Number.isSafeInteger(number) || number < 1 || number > 100000) throw new Error('QUEUE_PAGE');
  const result = await pool.query(`
    SELECT p.page_number,p.has_text,left(p.text_content,16384) AS text,
           length(p.text_content)>16384 AS truncated
    FROM monitor_discoveries d JOIN ingested_pages p ON p.run_id=d.run_id
    WHERE d.id=$1 AND p.page_number=$2`, [id, number]);
  return result.rows[0] || null;
}
module.exports = { listPending, show, page };
