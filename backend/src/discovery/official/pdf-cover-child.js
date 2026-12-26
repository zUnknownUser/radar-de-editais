'use strict';
const path = require('node:path');

async function readInput() {
  const size = Number(process.argv[2]);
  if (!Number.isInteger(size) || size < 5 || size > 20 * 1024 * 1024) throw new Error();
  const data = new Uint8Array(size);
  let offset = 0;
  for await (const chunk of process.stdin) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== size) throw new Error();
  return data;
}

async function extract() {
  // Older Node versions can return false for an unknown permission scope.
  if (!process.send || !process.permission || !process.allowedNodeEnvironmentFlags.has('--allow-net') ||
      process.permission.has('net') || process.permission.has('fs.read') ||
      process.permission.has('fs.write') || process.permission.has('child')) throw new Error();
  const data = await readInput();
  if (process.argv[3] === 'pages') {
    const { extractPdf } = require('../../ingestion/extract');
    return extractPdf(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  }
  const assets = path.dirname(require.resolve('pdfjs-dist/package.json'));
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data, stopAtErrors: true, verbosity: 0, disableFontFace: true, useSystemFonts: false,
    useWorkerFetch: false, useWasm: false, disableAutoFetch: true, disableWorkerRendering: true,
    enableXfa: false, isEvalSupported: false,
    standardFontDataUrl: path.join(assets, 'standard_fonts') + path.sep,
    cMapUrl: path.join(assets, 'cmaps') + path.sep, cMapPacked: true
  });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    let text = '', separator = '';
    for await (const { items } of page.streamTextContent()) {
      for (const item of items) {
        if (typeof item.str !== 'string') continue;
        if (text.length + separator.length + item.str.length > 100000) throw new Error();
        text += separator + item.str;
        separator = item.hasEOL ? '\n' : ' ';
      }
    }
    return text.replace(/\0/g, '\uFFFD').trim();
  } finally { await task.destroy(); }
}

if (require.main === module) {
  extract().then(value => process.send(value), () => { process.exitCode = 1; });
}
