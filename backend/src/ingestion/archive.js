'use strict';
const fs = require('node:fs/promises');
const constants = require('node:fs').constants;
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const MAX_BYTES = 20 * 1024 * 1024;
const PDF_HEADER = Buffer.from('%PDF-');
const hash = data => createHash('sha256').update(data).digest('hex');

async function checkDirectory(root) {
  const dir = await fs.lstat(path.resolve(root));
  if (!dir.isDirectory() || dir.isSymbolicLink()) throw new Error('INVALID_ARCHIVE_DIR');
}

async function verifyStored(file, expected, size) {
  const h = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await h.stat();
    if (!stat.isFile() || stat.size < PDF_HEADER.length || stat.size > MAX_BYTES ||
        (size !== undefined && stat.size !== size)) throw new Error('ARCHIVE_MISMATCH');
    // Read at most the initial size, even if the file grows during verification.
    const digest = createHash('sha256');
    const header = Buffer.alloc(PDF_HEADER.length);
    const chunk = Buffer.alloc(Math.min(64 * 1024, stat.size));
    let used = 0;
    while (used < stat.size) {
      const { bytesRead } = await h.read(chunk, 0, Math.min(stat.size - used, chunk.length), null);
      if (!bytesRead) throw new Error('ARCHIVE_MISMATCH');
      if (used < header.length) chunk.copy(header, used, 0, bytesRead);
      digest.update(chunk.subarray(0, bytesRead));
      used += bytesRead;
    }
    const current = await fs.lstat(file);
    if (!current.isFile() || current.dev !== stat.dev || current.ino !== stat.ino ||
        current.size !== stat.size || current.mtimeMs !== stat.mtimeMs ||
        !header.equals(PDF_HEADER) || digest.digest('hex') !== expected) throw new Error('ARCHIVE_MISMATCH');
  } finally { await h.close(); }
}

// Read-only check in an operator-controlled archive. Never create a missing file or directory.
async function verifyArchivedPdf(root, sha256) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('INVALID_ARCHIVE_DIR');
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error('INVALID_ARCHIVE_INPUT');
  await checkDirectory(root);
  await verifyStored(path.join(root, `${sha256}.pdf`), sha256);
}

async function archivePdf(root, data) {
  if (!root || !Buffer.isBuffer(data) || data.length > MAX_BYTES ||
      !data.subarray(0, PDF_HEADER.length).equals(PDF_HEADER)) throw new Error('INVALID_ARCHIVE_INPUT');
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  await checkDirectory(root);
  const sha256 = hash(data);
  const target = path.join(root, `${sha256}.pdf`);
  const temp = path.join(root, `.tmp-${randomUUID()}`);
  let created = false;
  try {
    const h = await fs.open(temp, 'wx', 0o600);
    try { await h.writeFile(data); await h.sync(); } finally { await h.close(); }
    try { await fs.link(temp, target); created = true; }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
    await verifyStored(target, sha256, data.length);
    return { sha256, file: target, created };
  } finally { await fs.unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}
module.exports = { archivePdf, verifyArchivedPdf, MAX_BYTES };
