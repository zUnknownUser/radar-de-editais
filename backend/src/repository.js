'use strict';
const { metadataColumns, metadataKeys } = require('./catalog-metadata');
const { summaryColumns, withSummary } = require('./catalog-summary');

const today = "(CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date";
// PostgreSQL's LEAST ignores NULLs. Keep records with no upcoming date reachable.
const updatedOrder = 'o.updated_at DESC, o.id';
const upcomingOrder = `LEAST(
  CASE WHEN o.registration_start >= ${today} THEN o.registration_start END,
  CASE WHEN o.registration_end >= ${today} THEN o.registration_end END,
  CASE WHEN o.exam_date >= ${today} THEN o.exam_date END
) ASC NULLS LAST, ${updatedOrder}`;
const registrationStatus = `CASE
    WHEN o.registration_end < ${today} THEN 'closed'
    WHEN o.registration_start > ${today} THEN 'upcoming'
    WHEN o.registration_start IS NOT NULL AND o.registration_end IS NOT NULL THEN 'open'
    ELSE 'unknown'
  END`;
const catalogColumns = `o.id, o.title, o.organization, catalog_label(o.area) AS area, o.updated_at, ${metadataColumns},
  ${registrationStatus} AS "registrationStatus",
  json_build_object('url', d.url, 'sha256', d.sha256, 'page', o.source_page) AS source`;
const published = `FROM opportunities o JOIN source_documents d ON d.id = o.source_id WHERE o.status = 'published'`;
const matching = `${published}
  AND ($1::text = '' OR ($1 !~ '(^|[[:space:]])-' AND o.search_vector @@ websearch_to_tsquery('portuguese', $1))
       OR catalog_terms(o.title, o.organization, concat_ws(' ',o.area,o.role_title,o.board)) @@ catalog_query($1))
  AND ($2::text[] IS NULL OR catalog_label(o.board) = ANY($2))
  AND ($3::text[] IS NULL OR o.uf = ANY($3))
  AND ($4::text[] IS NULL OR catalog_label(o.area) = ANY($4))
  AND ($5::text IS NULL OR ${registrationStatus} = $5)
  AND ($6::integer IS NULL OR o.registration_end BETWEEN ${today} AND ${today} + $6::integer)
  AND ($7::uuid[] IS NULL OR o.id = ANY($7))`;

function searchParams(q, { board, uf, area, registrationStatus, deadlineDays, id } = {}) {
  // Smart quotes are token characters under LC_CTYPE=C. Give websearch the
  // same phrase delimiters across locales, without changing stored text.
  const query = q.replace(/[“”]/g, '"');
  return [query, board ?? null, uf ?? null, area ?? null, registrationStatus ?? null, deadlineDays ?? null, id ?? null];
}

function catalogItem(row) {
  if (row.board != null) row.board = row.board.trim() || null;
  for (const key of metadataKeys) if (row[key] == null) delete row[key];
  return row;
}

const configs = {
favorites: { table: 'favorites', key: 'opportunity_id', value: 'saved', source: "opportunities r", condition: "r.status = 'published'" },
progress: { table: 'progress', key: 'topic_id', value: 'completed', source: "topics r JOIN sections s ON s.id=r.section_id JOIN opportunities o ON o.id=s.opportunity_id", condition: "o.status = 'published'" }
};
function repository(pool) {
return {
async ready() {
  // Exercise the catalog schema as well as the database connection. No data
  // is exposed, and a missing migration fails readiness before serving traffic.
  await pool.query({
    text: `SELECT catalog_terms(title, organization, area), catalog_query('teste'),
                  catalog_label(area), board, uf, registration_start, registration_end, ${summaryColumns}
           FROM opportunities o LIMIT 0`,
    query_timeout: 3000
  });
},
async list(q, limit, offset, filters) {
  const order = filters?.order === 'upcoming' ? upcomingOrder : updatedOrder;
  const sql = `SELECT ${catalogColumns} ${matching} ORDER BY ${order} LIMIT $8 OFFSET $9`;
  const result = await pool.query(sql, [...searchParams(q, filters), limit, offset]);
  return result.rows.map(catalogItem);
},
async count(q, filters) {
  const result = await pool.query(`SELECT count(*)::integer AS count ${matching}`, searchParams(q, filters));
  return result.rows[0].count;
},
async filters() {
  const sql = `SELECT
    COALESCE(array_agg(DISTINCT board ORDER BY board) FILTER (WHERE length(board) BETWEEN 1 AND 200), '{}') AS boards,
    COALESCE(array_agg(DISTINCT uf ORDER BY uf) FILTER (WHERE uf ~ '[^[:space:]]'), '{}') AS ufs,
    COALESCE(array_agg(DISTINCT area ORDER BY area) FILTER (WHERE length(area) BETWEEN 1 AND 200), '{}') AS areas
    FROM (
      SELECT catalog_label(board) AS board, uf, catalog_label(area) AS area
      FROM opportunities WHERE status = 'published'
    ) labels`;
  return (await pool.query(sql)).rows[0];
},
async detail(id) {
  // One statement gives the header, source and tree the same MVCC snapshot.
  const result = await pool.query(`SELECT ${catalogColumns}, ${summaryColumns},
    COALESCE((
      SELECT json_agg(json_build_object(
        'id', s.id, 'title', s.title, 'position', s.position,
        'topics', (
          SELECT json_agg(json_build_object(
            'id', t.id, 'title', t.title, 'position', t.position,
            'page_start', t.page_start, 'page_end', t.page_end
          ) ORDER BY t.position)
          FROM topics t WHERE t.section_id = s.id
        )
      ) ORDER BY s.position)
      FROM sections s WHERE s.opportunity_id = o.id
    ), '[]'::json) AS sections
    ${published} AND o.id = $1`, [id]);
  return result.rows.length ? catalogItem(withSummary(result.rows[0])) : null;
},
async state(kind, uid, limit, offset) {
const c = configs[kind];
const sql = `SELECT ${c.key} AS id,${c.value} AS value,version,updated_at FROM ${c.table} WHERE uid=$1 ORDER BY ${c.key} LIMIT $2 OFFSET $3`;
return (await pool.query(sql, [uid, limit, offset])).rows;
},
async writeState(kind, uid, id, value, expected) {
const c = configs[kind];
const valid = `SELECT r.id FROM ${c.source} WHERE r.id=$2 AND ${c.condition}`;
let result;
if (expected === 0) {
result = await pool.query(`INSERT INTO ${c.table}(uid,${c.key},${c.value},version) SELECT $1,r.id,$3,1 FROM ${c.source} WHERE r.id=$2 AND ${c.condition} ON CONFLICT DO NOTHING RETURNING ${c.key} AS id,${c.value} AS value,version,updated_at`, [uid,id,value]);
} else {
result = await pool.query(`UPDATE ${c.table} SET ${c.value}=$3,version=version+1,updated_at=now() WHERE uid=$1 AND ${c.key}=$2 AND version=$4 AND EXISTS (${valid}) RETURNING ${c.key} AS id,${c.value} AS value,version,updated_at`, [uid,id,value,expected]);
}
if (result.rowCount) return { status: 'ok', row: result.rows[0] };
const exists = await pool.query(valid.replace("$2", "$1"), [id]);
if (!exists.rowCount) return { status: 'not_found' };
const current = await pool.query(`SELECT ${c.key} AS id,${c.value} AS value,version,updated_at FROM ${c.table} WHERE uid=$1 AND ${c.key}=$2`, [uid,id]);
return { status: 'conflict', row: current.rows[0] || null };
}
};
}
module.exports = { repository };
