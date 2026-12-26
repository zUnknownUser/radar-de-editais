'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { excerpts } = require('../src/search/excerpts');
const { FEDERAL, UFOPA, DOWNLOAD, federalPages, ufopaPages, ufopaPdf, offline, pdf } = require('./fixtures/discovery-official');
const { extractPdf } = require('../src/ingestion/extract');
const page = (text_content, page_number = 1) => ({ page_number, text_content });

test('extract only the corroborated opening in the DOU, including PDF.js spacing', async () => {
  const docs = federalPages();
  const [{ payload }] = await offline(FEDERAL, docs).fetch();
  const text = 'Ato anterior. CPF 111.222.333-44. Remuneração inicial: R$ 1.000,00\n' + docs.get(DOWNLOAD);
  const pages = (await extractPdf(await pdf(text))).map(p => page(p.text, p.pageNumber));
  const results = excerpts(FEDERAL, payload, pages);
  assert.deepEqual(results, [{ label: 'Cargos e vagas', page: 1,
    value: '3 vagas de Auditor-Fiscal da Receita Federal do Brasil (AFRFB) e 5 vagas de Analista-Tributário da Receita Federal do Brasil (ATRFB)' }]);
  assert.deepEqual(excerpts(FEDERAL, { ...payload, vacancies: 12 }, pages), []);
  assert.deepEqual(excerpts(FEDERAL, payload, [page(text.replace('torna pública', 'não torna pública'))]), []);
  assert.deepEqual(excerpts('espcex', payload, pages), []);
});

test('two university modalities remain distinct and later acts block optional fields', async () => {
  const docs = ufopaPages();
  const [permanent, temporary] = await offline(UFOPA, docs).fetch();
  const first = page(docs.get(ufopaPdf(7)));
  const later = page('Edital nº 7/2026\nRemuneração inicial: R$ 4.500,00', 2);
  assert.deepEqual(excerpts(UFOPA, permanent.payload, [first, later]), [
    { label: 'Cargo', value: 'professor da carreira do magistério superior', page: 1 }
  ]);
  assert.deepEqual(excerpts(UFOPA, temporary.payload, [first]), []);
  assert.deepEqual(excerpts(UFOPA, temporary.payload, [page(docs.get(ufopaPdf(8)))]), [{
    label: 'Funções temporárias', page: 1,
    value: 'Professor Substituto e Profissional Técnico Especializado em Língua de Sinais'
  }]);
});

test('only closed-vocabulary, explicitly labeled values under the same identifier can be cited', async () => {
  const docs = federalPages();
  const [{ payload }] = await offline(FEDERAL, docs).fetch();
  const first = page(docs.get(DOWNLOAD));
  const summary = page('EDITAL nº 7/2026 RFB\nData da prova objetiva: 28/02/2027\nRemuneração inicial de Auditor-Fiscal: R$ 7.123,45\nDisciplinas da prova objetiva: Matemática, Português\nContato teste@example.com', 2);
  assert.deepEqual(excerpts(FEDERAL, payload, [first, summary]).slice(1), [
    { label: 'Prova objetiva', value: 'Data da prova objetiva: 28/02/2027', page: 2 },
    { label: 'Remuneração de auditor-fiscal', value: 'Remuneração inicial de Auditor-Fiscal: R$ 7.123,45', page: 2 },
    { label: 'Matérias', value: 'Disciplinas da prova objetiva: Matemática, Português', page: 2 }
  ]);
  const different = page('Edital nº 7/2026 RFB\nData da prova objetiva: 25/04/2027', 3);
  assert.equal(excerpts(FEDERAL, payload, [first, summary, different]).some(r => r.label === 'Prova objetiva'), false);
  for (const line of ['Data da prova objetiva: 29/02/2027', 'Remuneração inicial: R$ 3.000,00',
    'Disciplinas da prova objetiva: Matemática, Maria', 'Remuneração inicial de Auditor-Fiscal: R$ 2.500,00 por 20 horas']) {
    assert.equal(excerpts(FEDERAL, payload, [first, page('Edital nº 7/2026 RFB\n' + line, 2)]).length, 1);
  }
});
