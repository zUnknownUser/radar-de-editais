'use strict';
const fs = require('node:fs/promises');
const { isAbsolute } = require('node:path');
const { Pool } = require('pg');
const { verifyArchivedPdf } = require('../ingestion/archive');
const { linkDraft, validateLinkInput } = require('./editorial-link');

const MAX_BYTES = 16 * 1024;
const SAFE_ERRORS = new Set([
  'LINK_CONFIG', 'LINK_FILE', 'LINK_ARCHIVE', 'LINK_INPUT', 'LINK_URL', 'LINK_CANDIDATE_NOT_FOUND',
  'LINK_REVIEW_CONFLICT', 'LINK_STATUS_CONFLICT', 'LINK_CONTENT_CONFLICT', 'LINK_SNAPSHOT_CONFLICT',
  'LINK_SOURCE_CONFLICT', 'LINK_REQUEST_CONFLICT', 'LINK_ALREADY_EXISTS',
  'NOT_FOUND', 'RUN_NOT_COMPLETE', 'SOURCE_RUN_MISMATCH', 'PAGE_NOT_EXTRACTED', 'INCOMPLETE_STRUCTURE'
]);

async function readInput(path) {
  try {
    const file = await fs.open(path, 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('LINK_FILE');
      const bytes = Buffer.alloc(MAX_BYTES + 1);
      let used = 0;
      while (used < bytes.length) {
        const { bytesRead } = await file.read(bytes, used, bytes.length - used, null);
        if (!bytesRead) break;
        used += bytesRead;
      }
      if (used > MAX_BYTES) throw new Error('LINK_FILE');
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used)));
    } finally { await file.close(); }
  } catch { throw new Error('LINK_FILE'); }
}

async function readVerifiedInput(path, archive) {
  if (typeof archive !== 'string' || !isAbsolute(archive)) throw new Error('LINK_CONFIG');
  const input = validateLinkInput(await readInput(path));
  try { await verifyArchivedPdf(archive, input.sha256); }
  catch { throw new Error('LINK_ARCHIVE'); }
  return input;
}

async function main() {
  if (process.argv.length !== 3 || !process.env.DATABASE_URL) throw new Error('LINK_CONFIG');
  const input = await readVerifiedInput(process.argv[2], process.env.RADAR_PDF_ARCHIVE);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try { console.log(JSON.stringify(await linkDraft(pool, input))); }
  finally { await pool.end(); }
}

if (require.main === module) main().catch(error => {
  console.error(SAFE_ERRORS.has(error.message) ? error.message : 'LINK_FAILED');
  process.exitCode = 1;
});

module.exports = { readInput, readVerifiedInput };
