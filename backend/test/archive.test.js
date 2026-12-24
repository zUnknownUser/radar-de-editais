'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { PDFDocument } = require('pdf-lib');
const { archivePdf, MAX_BYTES } = require('../src/ingestion/archive');
test('archive is content-addressed, concurrent and rejects corruption', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-archive-test-'));
  try {
    const doc = await PDFDocument.create(); doc.addPage();
    const data = Buffer.from(await doc.save());
    const digest = createHash('sha256').update(data).digest('hex');
    const results = await Promise.all(Array.from({ length: 8 }, () => archivePdf(dir, data)));
    assert.equal(results.filter(r => r.created).length, 1);
    assert.ok(results.every(r => r.sha256 === digest && r.file === path.join(dir, digest + '.pdf')));
    assert.deepEqual(await fs.readFile(results[0].file), data);
    assert.deepEqual(await fs.readdir(dir), [digest + '.pdf']);
    await fs.writeFile(results[0].file, Buffer.alloc(data.length));
    await assert.rejects(archivePdf(dir, data), /ARCHIVE_MISMATCH/);
    assert.deepEqual(await fs.readdir(dir), [digest + '.pdf']);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
test('archive fails closed on invalid input and symlink targets', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-archive-test-'));
  try {
    await assert.rejects(archivePdf(dir, Buffer.from('not pdf')), /INVALID_ARCHIVE_INPUT/);
    await assert.rejects(archivePdf(dir, Buffer.alloc(MAX_BYTES + 1)), /INVALID_ARCHIVE_INPUT/);
    const data = Buffer.from('%PDF-fake');
    const digest = createHash('sha256').update(data).digest('hex');
    await fs.symlink('/dev/null', path.join(dir, digest + '.pdf'));
    await assert.rejects(archivePdf(dir, data));
    assert.deepEqual(await fs.readdir(dir), [digest + '.pdf']);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
