'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const { MAX_BYTES } = require('../../ingestion/archive');

const PDF_HEADER = Buffer.from('%PDF-');
const PDF_ASSETS = path.dirname(require.resolve('pdfjs-dist/package.json'));
const MAX_TEXT = 100000;
function validPages(pages) {
  if (!Array.isArray(pages) || !pages.length || pages.length > 500) return false;
  let total = 0;
  return pages.every((page, index) => {
    if (page?.pageNumber !== index + 1 || typeof page.text !== 'string' || page.text.length > 200000 ||
        page.hasText !== Boolean(page.text.length) || !page.text.isWellFormed()) return false;
    total += page.text.length;
    return total <= 5000000;
  });
}

// A fresh process per untrusted document. No inherited environment, execArgv,
// web access, writes, native canvas, stdout or stderr. The memory flags bound
// V8's heap, not total RSS. Production still needs operating-system limits.
function extract(buffer, signal, full) {
  return new Promise((resolve, reject) => {
    const deadline = performance.now() + (full ? 45000 : 15000);
    const child = spawn(process.execPath, [
      '--permission', '--allow-fs-read=' + PDF_ASSETS,
      ...(full ? ['--allow-fs-read=' + require.resolve('../../ingestion/extract')] : []),
      '--no-addons', '--disallow-code-generation-from-strings',
      full ? '--max-old-space-size=256' : '--max-old-space-size=128', '--max-semi-space-size=8',
      path.join(__dirname, 'pdf-cover-child.js'), String(buffer.length), full ? 'pages' : 'cover'
    ], { env: {}, stdio: ['pipe', 'ignore', 'ignore', 'ipc'] });
    let result, done = false;
    const timer = setTimeout(fail, Math.max(0, Math.ceil(deadline - performance.now())));
    function cleanup() {
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', fail);
    }
    function fail() {
      if (done) return;
      cleanup();
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      reject(new Error('DISCOVERY_PDF'));
    }
    child.on('error', fail);
    if (!child.stdin) return fail();
    child.stdin.on('error', fail);
    child.on('message', value => {
      const valid = full ? validPages(value) : typeof value === 'string' && value.trim() &&
        value.length <= MAX_TEXT && value.isWellFormed();
      if (result !== undefined || !valid) return fail();
      result = value;
    });
    child.once('close', code => {
      if (done) return;
      if (code !== 0 || result === undefined || performance.now() >= deadline) return fail();
      cleanup();
      resolve(result);
    });
    signal?.addEventListener('abort', fail, { once: true });
    child.stdin.end(buffer);
  });
}

async function read(buffer, signal, full) {
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_BYTES ||
      !buffer.subarray(0, PDF_HEADER.length).equals(PDF_HEADER) ||
      (signal !== undefined && !(signal instanceof AbortSignal)) || signal?.aborted)
    throw new Error('DISCOVERY_PDF');
  try { return await extract(buffer, signal, full); }
  catch { throw new Error('DISCOVERY_PDF'); }
}

module.exports = {
  readCover: (buffer, signal) => read(buffer, signal, false),
  readPages: (buffer, signal) => read(buffer, signal, true)
};
