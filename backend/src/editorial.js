const { createHash } = require('node:crypto');
function fields(o, names) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some(k => !names.includes(k))) throw new Error('INVALID_FIELDS');
}
function label(v, max = 200) {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max) throw new Error('INVALID_TEXT');
  return v.trim();
}
function page(v) {
  if (!Number.isInteger(v) || v < 1 || v > 2000) throw new Error('INVALID_PAGE');
  return v;
}
function normalize(x) {
  fields(x, ['title','organization','area','sourcePage','sections']);
  if (!Array.isArray(x.sections) || !x.sections.length || x.sections.length > 100) throw new Error('INVALID_SECTIONS');
  let count = 0;
  const sections = x.sections.map(s => {
    fields(s, ['title','topics']);
    if (!Array.isArray(s.topics) || !s.topics.length || s.topics.length > 100) throw new Error('INVALID_TOPICS');
    count += s.topics.length;
    return { title: label(s.title), topics: s.topics.map(t => {
      fields(t, ['title','pageStart','pageEnd']);
      const start = page(t.pageStart), end = page(t.pageEnd);
      if (end < start) throw new Error('INVALID_RANGE');
      return { title: label(t.title), pageStart: start, pageEnd: end };
    }) };
  });
  if (count > 1000) throw new Error('TOO_MANY_TOPICS');
  return { title: label(x.title), organization: label(x.organization), area: label(x.area), sourcePage: page(x.sourcePage), sections };
}
async function transaction(pool, fn) {
  const db = await pool.connect();
  try { await db.query('BEGIN'); const result = await fn(db); await db.query('COMMIT'); return result; }
  catch (e) { await db.query('ROLLBACK'); throw e; }
  finally { db.release(); }
}
async function createDraft(pool, runId, editorKey, input) {
  editorKey = label(editorKey, 100);
  const data = normalize(input);
  const hash = createHash('sha256').update(JSON.stringify(data)).digest('hex');
  return transaction(pool, async db => {
    const run = (await db.query("SELECT r.source_id,r.status,d.page_count FROM ingestion_runs r LEFT JOIN source_documents d ON d.id=r.source_id WHERE r.id=$1 FOR UPDATE OF r", [runId])).rows[0];
    if (!run || run.status !== 'complete') throw new Error('RUN_NOT_COMPLETE');
    const existing = (await db.query('SELECT payload_sha256,opportunity_id FROM editorial_imports WHERE run_id=$1 AND editor_key=$2', [runId, editorKey])).rows[0];
    if (existing) {
      if (existing.payload_sha256 !== hash) throw new Error('EDITOR_KEY_CONFLICT');
      return { id: existing.opportunity_id, reused: true };
    }
    const pages = new Set((await db.query('SELECT page_number FROM ingested_pages WHERE run_id=$1', [runId])).rows.map(p => p.page_number));
    const required = new Set([data.sourcePage]);
    for (const s of data.sections) for (const t of s.topics) for (let n=t.pageStart; n<=t.pageEnd; n++) required.add(n);
    for (const n of required) if (n > run.page_count || !pages.has(n)) throw new Error('PAGE_NOT_EXTRACTED');
    const opp = (await db.query('INSERT INTO opportunities(title,organization,area,source_id,source_page) VALUES ($1,$2,$3,$4,$5) RETURNING id', [data.title,data.organization,data.area,run.source_id,data.sourcePage])).rows[0];
    for (const [i,s] of data.sections.entries()) {
      const section = (await db.query('INSERT INTO sections(opportunity_id,title,position) VALUES ($1,$2,$3) RETURNING id', [opp.id,s.title,i])).rows[0];
      for (const [j,t] of s.topics.entries()) await db.query('INSERT INTO topics(section_id,title,position,page_start,page_end) VALUES ($1,$2,$3,$4,$5)', [section.id,t.title,j,t.pageStart,t.pageEnd]);
    }
    await db.query('INSERT INTO editorial_imports(run_id,editor_key,payload_sha256,opportunity_id) VALUES ($1,$2,$3,$4)', [runId,editorKey,hash,opp.id]);
    return { id: opp.id, reused: false };
  });
}
async function snapshot(db, id) {
  const item = (await db.query('SELECT o.id,o.title,o.organization,o.area,o.source_page,o.status,o.reviewed_at,o.reviewed_by,d.url,d.sha256,d.page_count,d.collected_at,i.run_id,i.editor_key FROM opportunities o JOIN source_documents d ON d.id=o.source_id JOIN editorial_imports i ON i.opportunity_id=o.id WHERE o.id=$1 FOR UPDATE OF o FOR SHARE OF d', [id])).rows[0];
  if (!item) throw new Error('NOT_FOUND');
  const sections = (await db.query('SELECT s.position,s.title,count(t.id)::int AS topic_count FROM sections s LEFT JOIN topics t ON t.section_id=s.id WHERE s.opportunity_id=$1 GROUP BY s.id ORDER BY s.position', [id])).rows;
  if (!sections.length || sections.some(s => !s.topic_count)) throw new Error('INCOMPLETE_STRUCTURE');
  const topics = (await db.query('SELECT s.position AS section_position,s.title AS section_title,t.position AS topic_position,t.title,t.page_start,t.page_end FROM sections s JOIN topics t ON t.section_id=s.id WHERE s.opportunity_id=$1 ORDER BY s.position,t.position', [id])).rows;
  const numbers = new Set([item.source_page]);
  for (const t of topics) for (let n=t.page_start; n<=t.page_end; n++) numbers.add(n);
  const pages = (await db.query('SELECT page_number,text_content,has_text FROM ingested_pages WHERE run_id=$1 AND page_number=ANY($2::int[]) ORDER BY page_number FOR SHARE', [item.run_id,[...numbers]])).rows;
  if ([...numbers].some(n => n > item.page_count) || pages.length !== numbers.size) throw new Error('PAGE_NOT_EXTRACTED');
  const content = { title:item.title, organization:item.organization, area:item.area, source_page:item.source_page, url:item.url, sha256:item.sha256, page_count:item.page_count, collected_at:item.collected_at, run_id:item.run_id, editor_key:item.editor_key, sections, topics, pages };
  const digest = createHash('sha256').update(JSON.stringify(content)).digest('hex');
  return { id:item.id, status:item.status, reviewed_at:item.reviewed_at, reviewed_by:item.reviewed_by, digest, content };
}
async function inspectDraft(pool, id) { return transaction(pool, db => snapshot(db, id)); }
async function transition(pool, id, from, to, actor, expectedDigest) {
  actor = label(actor);
  if (![['draft','reviewed'],['reviewed','published'],['reviewed','draft'],['published','draft']].some(pair => pair[0] === from && pair[1] === to)) throw new Error('INVALID_TRANSITION');
  if (!/^[0-9a-f]{64}$/.test(expectedDigest || '')) throw new Error('DIGEST_REQUIRED');
  return transaction(pool, async db => {
    const current = await snapshot(db, id);
    if (current.status !== from) throw new Error('STATUS_CONFLICT');
    if (current.digest !== expectedDigest) throw new Error('CONTENT_CONFLICT');
    if (to === 'published') {
      const lastReview = (await db.query("SELECT content_sha256 FROM editorial_events WHERE opportunity_id=$1 AND to_status='reviewed' ORDER BY id DESC LIMIT 1", [id])).rows[0];
      if (!lastReview || lastReview.content_sha256 !== current.digest) throw new Error('REVIEW_CONTENT_CONFLICT');
    }
    const review = to === 'reviewed';
    await db.query('UPDATE opportunities SET status=$1, reviewed_at=CASE WHEN $2 THEN now() ELSE reviewed_at END, reviewed_by=CASE WHEN $2 THEN $3 ELSE reviewed_by END WHERE id=$4', [to,review,actor,id]);
    await db.query('INSERT INTO editorial_events(opportunity_id,actor,from_status,to_status,content_sha256) VALUES ($1,$2,$3,$4,$5)', [id,actor,from,to,current.digest]);
    return { id, status:to, digest:current.digest };
  });
}
module.exports = { normalize, createDraft, inspectDraft, transition };
