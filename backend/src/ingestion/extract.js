const path = require('node:path');
const pdfAssets = path.dirname(require.resolve('pdfjs-dist/package.json'));
const EXTRACTOR_VERSION = 'pdfjs-text-v1';
async function extractPdf(buffer) {
const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 20 * 1024 * 1024) throw new Error('PDF_SIZE');
const task = getDocument({ data: new Uint8Array(buffer), disableFontFace: true, useSystemFonts: false, isEvalSupported: false, stopAtErrors: true, standardFontDataUrl: path.join(pdfAssets, 'standard_fonts') + path.sep, cMapUrl: path.join(pdfAssets, 'cmaps') + path.sep, cMapPacked: true });
try {
const doc = await task.promise;
if (doc.numPages < 1 || doc.numPages > 500) throw new Error('PDF_PAGES');
const pages = [];
let total = 0;
for (let n = 1; n <= doc.numPages; n++) {
const page = await doc.getPage(n);
const content = await page.getTextContent();
const value = content.items.map(item => typeof item.str === 'string' ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').replace(/\x00/g, '\uFFFD').trim();
total += value.length;
if (value.length > 200000 || total > 5000000) throw new Error('PDF_TEXT_SIZE');
pages.push({ pageNumber: n, text: value, hasText: value.length > 0 });
page.cleanup();
}
return pages;
} finally { await task.destroy(); }
}

module.exports = { extractPdf, EXTRACTOR_VERSION };
