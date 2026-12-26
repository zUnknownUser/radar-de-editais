const { createHash } = require('node:crypto');
const { extractPdf, EXTRACTOR_VERSION } = require('./extract');
async function ingestPdf(pool, sourceUrl, buffer, options = {}) {
const url = new URL(sourceUrl);
if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('SOURCE_URL');
if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 20 * 1024 * 1024) throw new Error('PDF_SIZE');
const canonicalUrl = url.href;
const sha = createHash('sha256').update(buffer).digest('hex');
let pages;
try { pages = await (options.extract ?? extractPdf)(buffer); }
catch (error) {
if (options.recordFailure !== false) await pool.query("INSERT INTO ingestion_runs(url,sha256,extractor_version,status,error_code) VALUES($1,$2,$3,'failed','PDF_EXTRACTION_FAILED') ON CONFLICT(url,sha256,extractor_version) DO UPDATE SET error_code='PDF_EXTRACTION_FAILED',updated_at=now() WHERE ingestion_runs.status='failed'", [canonicalUrl, sha, EXTRACTOR_VERSION]);
throw error;
}
const client = await pool.connect();
try {
await client.query('BEGIN');
let source = await client.query('INSERT INTO source_documents(url,sha256,page_count) VALUES($1,$2,$3) ON CONFLICT(url,sha256) DO NOTHING RETURNING id,page_count', [canonicalUrl, sha, pages.length]);
if (!source.rowCount) source = await client.query('SELECT id,page_count FROM source_documents WHERE url=$1 AND sha256=$2', [canonicalUrl, sha]);
if (!source.rowCount || source.rows[0].page_count !== pages.length) throw new Error('SOURCE_PAGE_COUNT_MISMATCH');
const sourceId = source.rows[0].id;
let run = await client.query("INSERT INTO ingestion_runs(url,sha256,extractor_version,status,source_id) VALUES($1,$2,$3,'complete',$4) ON CONFLICT(url,sha256,extractor_version) DO UPDATE SET status='complete',source_id=EXCLUDED.source_id,error_code=NULL,updated_at=now() WHERE ingestion_runs.status='failed' RETURNING id", [canonicalUrl, sha, EXTRACTOR_VERSION, sourceId]);
const created = run.rowCount > 0;
if (!created) run = await client.query("SELECT id FROM ingestion_runs WHERE url=$1 AND sha256=$2 AND extractor_version=$3 AND status='complete'", [canonicalUrl, sha, EXTRACTOR_VERSION]);
if (!run.rowCount) throw new Error('INGESTION_CONFLICT');
const runId = run.rows[0].id;
if (created) for (const page of pages) {
await client.query('INSERT INTO ingested_pages(run_id,page_number,text_content,has_text) VALUES($1,$2,$3,$4)', [runId, page.pageNumber, page.text, page.hasText]);
}
const result = { runId, sourceId, sha256: sha, pageCount: pages.length, reused: !created };
// The callback uses this transaction; throwing rolls back the ingestion.
if (options.beforeCommit) await options.beforeCommit(client, result);
await client.query('COMMIT');
return result;
} catch (error) { await client.query('ROLLBACK'); throw error; }
finally { client.release(); }
}
module.exports = { ingestPdf };
