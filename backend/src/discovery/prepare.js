'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { verifyArchivedPdf, MAX_BYTES } = require('../ingestion/archive');
const { ingestPdf } = require('../ingestion/ingest');
const { readPages } = require('./official/pdf-cover');
const { documentEvidence } = require('./official/evidence');
const { selectSource } = require('./sources');

async function currentEvidence(db, selected, fingerprint, lock = false) {
  const result = await db.query(`
    SELECT c.payload, c.last_observed_attempt_id::text AS attempt_id, a.responses
    FROM discovery_candidates c
    JOIN discovery_attempts a ON (a.source, a.id) = (c.source, c.last_observed_attempt_id)
    JOIN discovery_source_status s ON s.source = c.source
    WHERE c.source=$1 AND c.fingerprint=$2 AND c.review_state <> 'dismissed'
      AND a.state='succeeded' AND s.last_success_at=a.finished_at
    ${lock ? 'FOR SHARE OF c, a, s' : ''}`, [selected.source, fingerprint]);
  const row = result.rows[0];
  if (!row) throw new Error('PREPARATION_STALE');
  const evidence = documentEvidence(selected, row.payload, fingerprint, row.responses);
  if (!evidence) throw new Error('PREPARATION_EVIDENCE');
  return { attemptId: row.attempt_id, document: evidence.document };
}

async function readArchive(root, document) {
  if (!Number.isSafeInteger(document.bytes) || document.bytes < 5 || document.bytes > MAX_BYTES)
    throw new Error('PREPARATION_ARCHIVE');
  await verifyArchivedPdf(root, document.sha256);
  const file = await fs.open(path.join(root, `${document.sha256}.pdf`), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== document.bytes) throw new Error('PREPARATION_ARCHIVE');
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error('PREPARATION_ARCHIVE');
      offset += bytesRead;
    }
    if (bytes.subarray(0, 5).toString() !== '%PDF-' ||
        createHash('sha256').update(bytes).digest('hex') !== document.sha256)
      throw new Error('PREPARATION_ARCHIVE');
    return bytes;
  } finally { await file.close(); }
}

async function prepareCandidate(pool, source, fingerprint, archive, signal) {
  const selected = selectSource(source);
  if (!selected.documentSource || !/^[0-9a-f]{64}$/.test(fingerprint))
    throw new Error('PREPARATION_INPUT');
  const initial = await currentEvidence(pool, selected, fingerprint);
  const bytes = await readArchive(archive, initial.document);
  return ingestPdf(pool, initial.document.url, bytes, {
    recordFailure: false,
    extract: buffer => readPages(buffer, signal),
    beforeCommit: async (db, run) => {
      signal?.throwIfAborted();
      const current = await currentEvidence(db, selected, fingerprint, true);
      if (current.attemptId !== initial.attemptId || current.document.url !== initial.document.url ||
          current.document.sha256 !== run.sha256) throw new Error('PREPARATION_STALE');
      await db.query(`
        INSERT INTO discovery_preparations(source, fingerprint, attempt_id, state, run_id, error_code)
        VALUES ($1,$2,$3,'complete',$4,NULL)
        ON CONFLICT (source,fingerprint) DO UPDATE SET attempt_id=EXCLUDED.attempt_id,
          state='complete', run_id=EXCLUDED.run_id, error_code=NULL, updated_at=clock_timestamp()`,
        [source, fingerprint, current.attemptId, run.runId]);
    }
  });
}

module.exports = { prepareCandidate, currentEvidence };

