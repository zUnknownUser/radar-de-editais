'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getEventListeners } = require('node:events');
const { PDFDocument } = require('pdf-lib');
const { readCover } = require('../src/discovery/official/pdf-cover');

const failure = { message: 'DISCOVERY_PDF' };

async function sample({ blank = false, largePage = 0 } = {}) {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([10000, 10000]);
  const second = pdf.addPage([10000, 10000]);
  if (!blank) first.drawText('Edital nº 01/2026 - Abertura de concurso público');
  second.drawText('Convocação de candidatos');
  if (largePage) {
    const page = largePage === 1 ? first : second;
    for (let i = 0; i < 101; i++) {
      page.drawText('A'.repeat(1000), { x: 0, y: 1000 - i * 5, size: 2 });
    }
  }
  return Buffer.from(await pdf.save());
}

test('isolated PDF extraction returns only page 1, ignoring excessive text later in the PDF', async () => {
  const controller = new AbortController();
  const data = await sample({ largePage: 2 });
  const copy = Buffer.from(data);
  assert.equal(await readCover(data, controller.signal), 'Edital nº 01/2026 - Abertura de concurso público');
  assert.deepEqual(data, copy);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

test('invalid, oversized and blank covers fail without leaking PDF information or using page 2', async () => {
  const tooLarge = Buffer.alloc(20 * 1024 * 1024 + 1);
  tooLarge.write('%PDF-');
  for (const bytes of [null, new Uint8Array(1), Buffer.from('html'), tooLarge, Buffer.from('%PDF-private-data'),
    await sample({ blank: true }), await sample({ largePage: 1 })]) {
    await assert.rejects(readCover(bytes), failure);
  }
});

test('abort before and during extraction rejects with a sanitized error and detaches handlers', async () => {
  const data = await sample();
  const controller = new AbortController();
  const pending = readCover(data, controller.signal);
  controller.abort(new Error('private reason'));
  await assert.rejects(pending, failure);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  await assert.rejects(readCover(data, controller.signal), failure);
});

test('the deadline covers process startup and all extraction work', async t => {
  const data = await sample();
  const controller = new AbortController();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const rejected = assert.rejects(readCover(data, controller.signal), failure);
  t.mock.timers.tick(15000);
  await rejected;
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});
