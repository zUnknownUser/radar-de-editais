'use strict';
const fs = require('node:fs/promises');
const constants = require('node:fs').constants;
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const MAX_BYTES = 20 * 1024 * 1024;
const hash = data => createHash('sha256').update(data).digest('hex');
async function verifyStored(file, expected, size) {
  const h = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await h.stat();
    if (!stat.isFile() || stat.size !== size || stat.size > MAX_BYTES) throw new Error('ARCHIVE_MISMATCH');
    if (hash(await h.readFile()) !== expected) throw new Error('ARCHIVE_MISMATCH');
  } finally { await h.close(); }
}
async function archivePdf(root, data) {
  if (!root || !Buffer.isBuffer(data) || data.length < 5 || data.length > MAX_BYTES || data.subarray(0, 5).toString('ascii') !== '%PDF-') throw new Error('INVALID_ARCHIVE_INPUT');
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  const dir = await fs.lstat(root);
  if (!dir.isDirectory() || dir.isSymbolicLink()) throw new Error('INVALID_ARCHIVE_DIR');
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
module.exports = { archivePdf, MAX_BYTES };
