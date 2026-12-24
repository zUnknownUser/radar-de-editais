'use strict';
const fs = require('node:fs/promises');
const { Pool } = require('pg');
const { ingestPdf } = require('./ingest');
const { archivePdf, MAX_BYTES } = require('./archive');
async function main() {
  const [url, file] = process.argv.slice(2);
  if (!url || !file || process.argv.length !== 4 || !process.env.DATABASE_URL || !process.env.RADAR_PDF_ARCHIVE) throw new Error('Uso: DATABASE_URL=... RADAR_PDF_ARCHIVE=... node src/ingest-cli.js URL_HTTPS arquivo.pdf');
  const source = new URL(url);
  if (source.protocol !== 'https:' || source.username || source.password || source.hash) throw new Error('SOURCE_URL');
  const handle = await fs.open(file, 'r');
  let data;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_BYTES) throw new Error('PDF_SIZE');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await handle.read(bytes, used, bytes.length - used, null);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (!used || used > MAX_BYTES) throw new Error('PDF_SIZE');
    data = bytes.subarray(0, used);
  } finally { await handle.close(); }
  const archived = await archivePdf(process.env.RADAR_PDF_ARCHIVE, data);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const result = await ingestPdf(pool, source.href, data);
    if (result.sha256 !== archived.sha256) throw new Error('ARCHIVE_HASH_MISMATCH');
    console.log(JSON.stringify({ ...result, archiveFile: archived.file, archiveCreated: archived.created }));
  } finally { await pool.end(); }
}
main().catch(error => { console.error('Ingestao falhou:', error.message); process.exitCode = 1; });
