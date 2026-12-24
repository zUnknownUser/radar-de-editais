const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { PDFDocument } = require('pdf-lib');
const { ingestPdf } = require('../src/ingestion/ingest');
const dbUrl = process.env.TEST_DATABASE_URL;
async function fixture(label) {
const pdf = await PDFDocument.create();
pdf.addPage().drawText(label);
pdf.addPage();
return Buffer.from(await pdf.save());
}
test('idempotent concurrent ingestion, revisions and failure isolation', { skip: !dbUrl }, async () => {
const pool = new Pool({ connectionString: dbUrl });
const url = 'https://example.org/test-' + randomUUID() + '.pdf';
try {
const bytes = await fixture('Edital teste A');
const [a, b] = await Promise.all([ingestPdf(pool, url, bytes), ingestPdf(pool, url, bytes)]);
assert.equal(a.runId, b.runId);
assert.equal(a.sourceId, b.sourceId);
assert.equal([a, b].filter(x => x.reused).length, 1);
const pages = await pool.query('SELECT page_number,text_content,has_text FROM ingested_pages WHERE run_id=$1 ORDER BY page_number', [a.runId]);
assert.equal(pages.rowCount, 2);
assert.match(pages.rows[0].text_content, /Edital teste A/);
assert.equal(pages.rows[1].has_text, false);
const next = await ingestPdf(pool, url, await fixture('Edital teste B'));
assert.notEqual(next.sha256, a.sha256);
assert.notEqual(next.sourceId, a.sourceId);
await assert.rejects(ingestPdf(pool, url, Buffer.from('invalid PDF')));
const runs = await pool.query('SELECT status,source_id,error_code FROM ingestion_runs WHERE url=$1 ORDER BY status', [url]);
assert.equal(runs.rowCount, 3);
assert.equal(runs.rows.filter(r => r.status === 'failed' && !r.source_id && r.error_code === 'PDF_EXTRACTION_FAILED').length, 1);
const opportunities = await pool.query('SELECT count(*)::int AS n FROM opportunities WHERE source_id IN (SELECT id FROM source_documents WHERE url=$1)', [url]);
assert.equal(opportunities.rows[0].n, 0);
await assert.rejects(ingestPdf(pool, 'http://example.org/file.pdf', bytes), /SOURCE_URL/);
} finally {
await pool.query('DELETE FROM ingested_pages WHERE run_id IN (SELECT id FROM ingestion_runs WHERE url=$1)', [url]);
await pool.query('DELETE FROM ingestion_runs WHERE url=$1', [url]);
await pool.query('DELETE FROM source_documents WHERE url=$1', [url]);
await pool.end();
}
});
