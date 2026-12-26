'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const { join } = require('node:path');
const { linkDraft } = require('../src/discovery/editorial-link');
const { readInput, readVerifiedInput } = require('../src/discovery/editorial-link-cli');
const { archivePdf, verifyArchivedPdf, MAX_BYTES } = require('../src/ingestion/archive');

const input = {
  source: 'olimpia-sp', fingerprint: 'a'.repeat(64), reviewEventId: '9007199254740993',
  opportunityId: randomUUID(), digest: 'b'.repeat(64), sha256: 'c'.repeat(64),
  url: 'https://example.org/edital.pdf', actor: 'editor', reason: 'Conferido', requestId: randomUUID()
};

test('manual link requires explicit source, exact event and clean HTTPS URL before database access', async () => {
  const pool = { connect: () => { throw new Error('CONNECTED'); } };
  await assert.rejects(linkDraft(pool, input), /^Error: CONNECTED$/);
  for (const key of Object.keys(input)) {
    const partial = { ...input };
    delete partial[key];
    await assert.rejects(linkDraft(pool, partial), /LINK_INPUT/);
  }
  for (const patch of [
    { source: 'other' }, { fingerprint: 'invalid' }, { digest: ['x'] }, { sha256: 'f'.repeat(65) },
    { reviewEventId: 1 }, { reviewEventId: '01' }, { reviewEventId: '9223372036854775808' },
    { actor: ' ' }, { actor: 'x'.repeat(129) }, { reason: 'a\nb' }, { reason: 'x'.repeat(501) }, { reason: '\ud800' },
    { opportunityId: 'invalid' }, { requestId: 'invalid' }, { status: 'published' }
  ]) await assert.rejects(linkDraft(pool, { ...input, ...patch }), /LINK_INPUT/);
  for (const url of [
    'http://example.org/f', 'https://user@example.org/f', 'https://example.org:8443/f',
    'https://127.0.0.1/f', 'https://[::1]/f', 'https://example.org/f?', 'https://example.org/f?token=x',
    'https://example.org/f#', 'https://example.org/f#page=2', 'https://example.org/a/../f',
    'https://example.org/' + 'a'.repeat(4096), 'invalid'
  ]) await assert.rejects(linkDraft(pool, { ...input, url }), /LINK_URL/);
});

test('manual link CLI reads bounded UTF-8 JSON without echoing malformed input', async () => {
  const dir = await fs.mkdtemp(join(os.tmpdir(), 'discovery-link-'));
  const file = join(dir, 'request.json');
  try {
    await fs.writeFile(file, JSON.stringify(input));
    assert.deepEqual(await readInput(file), input);
    for (const invalid of ['{private', '{}'.padEnd(16385), Buffer.from([34, 255, 34])]) {
      await fs.writeFile(file, invalid);
      await assert.rejects(readInput(file), { message: 'LINK_FILE' });
    }
    await assert.rejects(readInput(dir), { message: 'LINK_FILE' });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('link CLI validates the request first and rechecks the archived PDF on each call', async () => {
  const dir = await fs.mkdtemp(join(os.tmpdir(), 'discovery-link-'));
  const file = join(dir, 'request.json');
  const archive = join(dir, 'archive');
  const request = async patch => fs.writeFile(file, JSON.stringify({ ...input, ...patch }));
  try {
    for (const root of [undefined, '', 'archive']) {
      await assert.rejects(readVerifiedInput(file, root), { message: 'LINK_CONFIG' });
    }
    await request({ sha256: '../bad' });
    await assert.rejects(readVerifiedInput(file, archive), { message: 'LINK_INPUT' });
    await request({ url: 'http://example.org' });
    await assert.rejects(readVerifiedInput(file, archive), { message: 'LINK_URL' });
    await request({});
    await assert.rejects(readVerifiedInput(file, archive), { message: 'LINK_ARCHIVE' });
    assert.deepEqual(await fs.readdir(dir), ['request.json']);

    const bytes = Buffer.from('%PDF-test');
    const stored = await archivePdf(archive, bytes);
    await request({ sha256: stored.sha256 });
    assert.deepEqual(await readVerifiedInput(file, archive), { ...input, sha256: stored.sha256 });
    const alias = join(dir, 'alias');
    await fs.symlink(archive, alias);
    await assert.rejects(readVerifiedInput(file, alias + '/'), { message: 'LINK_ARCHIVE' });
    await fs.writeFile(stored.file, '%PDF-fake');
    await assert.rejects(readVerifiedInput(file, archive), { message: 'LINK_ARCHIVE' });
    await fs.unlink(stored.file);
    await assert.rejects(readVerifiedInput(file, archive), { message: 'LINK_ARCHIVE' });
    const outside = join(dir, 'other.pdf');
    await fs.writeFile(outside, bytes);
    await fs.symlink(outside, stored.file);
    await assert.rejects(readVerifiedInput(file, archive), { message: 'LINK_ARCHIVE' });
    await fs.unlink(stored.file);
    await fs.mkdir(stored.file);
    await assert.rejects(readVerifiedInput(file, archive), { message: 'LINK_ARCHIVE' });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('archive check enforces exact binary signature and the 20 MiB limit even for matching hashes', async () => {
  const dir = await fs.mkdtemp(join(os.tmpdir(), 'discovery-archive-'));
  try {
    const digest = data => createHash('sha256').update(data).digest('hex');
    await assert.rejects(verifyArchivedPdf('relative', input.sha256), /INVALID_ARCHIVE_DIR/);
    await assert.rejects(verifyArchivedPdf(dir, '../invalid'), /INVALID_ARCHIVE_INPUT/);
    for (const bytes of [Buffer.from('text'), Buffer.from('other'), Buffer.from([0xa5, 80, 68, 70, 45])]) {
      const sha = digest(bytes);
      await fs.writeFile(join(dir, sha + '.pdf'), bytes);
      await assert.rejects(verifyArchivedPdf(dir, sha), /ARCHIVE_MISMATCH/);
      await assert.rejects(archivePdf(dir, bytes), /INVALID_ARCHIVE_INPUT/);
    }
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    bytes.write('%PDF-');
    for (const size of [MAX_BYTES, MAX_BYTES + 1]) {
      const sha = digest(bytes.subarray(0, size));
      const file = join(dir, sha + '.pdf');
      await fs.writeFile(file, bytes.subarray(0, 5));
      await fs.truncate(file, size);
      if (size === MAX_BYTES) await verifyArchivedPdf(dir, sha);
      else await assert.rejects(verifyArchivedPdf(dir, sha), /ARCHIVE_MISMATCH/);
    }
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
