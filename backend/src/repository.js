'use strict';
const configs = {
favorites: { table: 'favorites', key: 'opportunity_id', value: 'saved', source: "opportunities r", condition: "r.status = 'published'" },
progress: { table: 'progress', key: 'topic_id', value: 'completed', source: "topics r JOIN sections s ON s.id=r.section_id JOIN opportunities o ON o.id=s.opportunity_id", condition: "o.status = 'published'" }
};
function repository(pool) {
return {
async list(q, limit, offset) {
const sql = `SELECT o.id,o.title,o.organization,o.area,o.updated_at, json_build_object('url',d.url,'sha256',d.sha256,'page',o.source_page) AS source FROM opportunities o JOIN source_documents d ON d.id=o.source_id WHERE o.status='published' AND ($1='' OR o.search_vector @@ websearch_to_tsquery('portuguese',$1)) ORDER BY o.updated_at DESC,o.id LIMIT $2 OFFSET $3`;
return (await pool.query(sql, [q, limit, offset])).rows;
},
async detail(id) {
const result = await pool.query(`SELECT o.id,o.title,o.organization,o.area,o.updated_at, json_build_object('url',d.url,'sha256',d.sha256,'page',o.source_page) AS source FROM opportunities o JOIN source_documents d ON d.id=o.source_id WHERE o.id=$1 AND o.status='published'`, [id]);
if (!result.rowCount) return null;
const rows = (await pool.query(`SELECT s.id AS section_id,s.title AS section_title,s.position AS section_position,t.id AS topic_id,t.title AS topic_title,t.position AS topic_position,t.page_start,t.page_end FROM sections s JOIN topics t ON t.section_id=s.id JOIN opportunities o ON o.id=s.opportunity_id WHERE s.opportunity_id=$1 AND o.status='published' ORDER BY s.position,t.position`, [id])).rows;
const sections = [];
for (const row of rows) {
let section = sections[sections.length - 1];
if (!section || section.id !== row.section_id) {
section = { id: row.section_id, title: row.section_title, position: row.section_position, topics: [] };
sections.push(section);
}
section.topics.push({ id: row.topic_id, title: row.topic_title, position: row.topic_position, page_start: row.page_start, page_end: row.page_end });
}
return { ...result.rows[0], sections };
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
