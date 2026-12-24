'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Pool } = require('pg');
const { PDFDocument } = require('pdf-lib');
const db = process.env.TEST_DATABASE_URL;
const local = 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres';
const run = promisify(execFile);
test('CLI archives original before idempotent ingestion, fails closed on corruption', { skip: db !== local }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-cli-test-'));
  const pool = new Pool({ connectionString: db });
  const url = 'https://example.org/cli-test-' + randomUUID() + '.pdf';
  const file = path.join(dir, 'input.pdf');
  const archive = path.join(dir, 'archive');
  const env = { ...process.env, DATABASE_URL: db, RADAR_PDF_ARCHIVE: archive };
  try {
    const doc = await PDFDocument.create(); doc.addPage().drawText('Teste ficticio');
    const data = Buffer.from(await doc.save()); await fs.writeFile(file, data);
    const first = JSON.parse((await run(process.execPath, ['src/ingestion/ingest-cli.js', url, file], { env })).stdout);
    assert.equal(first.archiveCreated, true); assert.equal(first.reused, false);
    assert.deepEqual(await fs.readFile(first.archiveFile), data);
    const second = JSON.parse((await run(process.execPath, ['src/ingestion/ingest-cli.js', url, file], { env })).stdout);
    assert.equal(second.archiveCreated, false); assert.equal(second.reused, true);
    assert.equal(second.runId, first.runId); assert.equal(second.sha256, first.sha256);
    await fs.writeFile(first.archiveFile, Buffer.alloc(data.length));
    await assert.rejects(run(process.execPath, ['src/ingestion/ingest-cli.js', url, file], { env }), /ARCHIVE_MISMATCH/);
    const rows = await pool.query('SELECT count(*)::int AS n FROM ingestion_runs WHERE url=$1', [url]);
    assert.equal(rows.rows[0].n, 1);
  } finally {
    await pool.query('DELETE FROM ingested_pages WHERE run_id IN (SELECT id FROM ingestion_runs WHERE url=$1)', [url]);
    await pool.query('DELETE FROM ingestion_runs WHERE url=$1', [url]);
    await pool.query('DELETE FROM source_documents WHERE url=$1', [url]);
    await pool.end(); await fs.rm(dir, { recursive: true, force: true });
  }
});
