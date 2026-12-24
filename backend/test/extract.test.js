const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const { extractPdf } = require('../src/ingestion/extract');
test('extracts ordered pages and flags blank pages without publishing', async () => {
const pdf = await PDFDocument.create();
pdf.addPage().drawText('Edital ficticio pagina um');
pdf.addPage();
pdf.addPage().drawText('Pagina tres');
const pages = await extractPdf(Buffer.from(await pdf.save()));
assert.equal(pages.length, 3);
assert.match(pages[0].text, /Edital ficticio pagina um/);
assert.equal(pages[1].hasText, false);
assert.match(pages[2].text, /Pagina tres/);
assert.deepEqual(pages.map(p => p.pageNumber), [1, 2, 3]);
});
test('rejects invalid or empty PDF', async () => {
await assert.rejects(extractPdf(Buffer.alloc(0)), /PDF_SIZE/);
await assert.rejects(extractPdf(Buffer.from('not a pdf')));
});
