'use strict';
const { Pool } = require('pg');
const { fetchPdf, sourceUrl } = require('./fetch');
const { archivePdf } = require('./archive');
const { ingestPdf } = require('./ingest');
async function main() {
  const [raw] = process.argv.slice(2);
  const { DATABASE_URL, RADAR_PDF_ARCHIVE, RADAR_SOURCE_HOST } = process.env;
  if (!raw || process.argv.length !== 3 || !DATABASE_URL || !RADAR_PDF_ARCHIVE || !RADAR_SOURCE_HOST) throw new Error('Uso: DATABASE_URL=... RADAR_PDF_ARCHIVE=... RADAR_SOURCE_HOST=host node src/acquire-cli.js URL_HTTPS');
  const source = sourceUrl(raw, RADAR_SOURCE_HOST);
  const data = await fetchPdf(source.href, RADAR_SOURCE_HOST);
  const archived = await archivePdf(RADAR_PDF_ARCHIVE, data);
  const pool = new Pool({ connectionString: DATABASE_URL });
  try {
    const result = await ingestPdf(pool, source.href, data);
    if (result.sha256 !== archived.sha256) throw new Error('ARCHIVE_HASH_MISMATCH');
    console.log(JSON.stringify({ ...result, archiveFile: archived.file, archiveCreated: archived.created }));
  } finally { await pool.end(); }
}
main().catch(error => { console.error('Aquisicao falhou:', error.message); process.exitCode = 1; });
