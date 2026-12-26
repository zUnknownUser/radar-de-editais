'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { UFOPA, UFOPA_INDEX, ufopaPdf, ufopaPages, offline } = require('./fixtures/discovery-official');
const { roleExcerpt } = require('../src/discovery/official/ufopa');

function differentNotice(id, year, role) {
  const pages = ufopaPages([id]);
  const temporary = id === 8;
  const original = temporary
    ? 'Professor Substituto e Profissional Técnico Especializado em Língua de Sinais'
    : 'Professor Efetivo';
  pages.set(UFOPA_INDEX, pages.get(UFOPA_INDEX).replaceAll(original, role).replaceAll('2026', year));
  const pdf = pages.get(ufopaPdf(id)).replaceAll('2026', year);
  pages.set(ufopaPdf(id), temporary ? pdf.replaceAll(original, role) : pdf
    .replace('professor da carreira do magistério superior', role)
    .replace('cargos efetivos da carreira do magistério superior', 'cargo efetivo de ' + role));
  return pages;
}

test('UFOPA matches other roles and editions across card, PDF heading and opening clause', async () => {
  for (const [id, year, role] of [[41, '2028', 'Analista de Tecnologia da Informação'],
    [12, '2027', 'Assistente em Administração'], [8, '2029', 'Professor Substituto de Matemática']]) {
    const docs = differentNotice(id, year, role);
    const [{ payload }] = await offline(UFOPA, docs).fetch();
    assert.equal(payload.role_excerpt, role);
    assert.equal(payload.notice_id, id + '/' + year);
    const cover = docs.get(ufopaPdf(id));
    assert.equal(roleExcerpt(payload, cover).value, role);
    assert.equal(roleExcerpt({ ...payload, role_excerpt: 'Outro' }, cover), null);
    assert.equal(roleExcerpt({ ...payload, notice_id: '9/2026' }, cover), null);
    for (const altered of [
      cover.replace(role, 'Enfermeiro'),
      cover.replace('torna pública', 'não torna pública'),
      cover.replace('torna pública', 'retificação do edital que torna pública'),
      cover.replace(role + '.', 'Administrador.'),
      cover.replace(role + '.', role + ' e Professor.')
    ]) {
      docs.set(ufopaPdf(id), altered);
      await assert.rejects(offline(UFOPA, docs).fetch(), /DISCOVERY_LINK/);
    }
  }
});

test('UFOPA rejects unbounded card labels before fetching PDFs and preserves original snapshots', async () => {
  for (const title of ['Professor de Fulano', 'Técnico em Informática para Maria', 'Resultado de seleção',
    'Professor Substituto', 'Convocação de Assistente em Administração']) {
    const run = offline(UFOPA, differentNotice(12, '2027', title));
    await assert.rejects(run.fetch(), /DISCOVERY_LINK/);
    assert.equal(run.calls.includes(ufopaPdf(12)), false);
  }
  const docs = ufopaPages();
  const records = await offline(UFOPA, docs).fetch();
  for (const { payload } of records) {
    assert.equal('role_excerpt' in payload, false);
    assert.equal(roleExcerpt(payload, docs.get(payload.pdf_url)).page, 1);
  }
});
test('UFOPA calendar returns only uniquely linked registration period', async () => {
  const { registration } = require('../src/discovery/official/ufopa-calendar');
  const { excerpts } = require('../src/search/excerpts');
  const docs = ufopaPages([8]);
  const [{ payload: data }] = await offline(UFOPA, docs).fetch();
  const payload = { ...data, later_publication_at: null };
  const cover = docs.get(payload.pdf_url);
  const row = 'Periodo de Inscricoes 20/12/2026 a 03/01/2027';
  const calendar = ['UNIVERSIDADE FEDERAL DO OESTE DO PARA', 'EDITAL N\u00ba 08/2026, DE 14 DE DEZEMBRO DE 2026',
    'PROCESSO SELETIVO SIMPLIFICADO PARA CONTRATACAO TEMPORARIA DE PROFESSOR',
    'SUBSTITUTO E PROFISSIONAL TECNICO ESPECIALIZADO EM LINGUA DE SINAIS',
    'ANEXO I - CRONOGRAMA DO PSS', 'Atividade Data/Horario', row].join('\n');
  const pages = [{ page_number: 1, text_content: cover }, { page_number: 2, text_content: calendar }];
  const expected = { label: 'Inscri\u00e7\u00f5es no edital de abertura', value: row, page: 2 };
  assert.deepEqual(registration(payload, pages), expected);
  assert.deepEqual(excerpts(UFOPA, payload, pages).at(-1), expected);
  const altered = text => [pages[0], { ...pages[1], text_content: text }];
  assert.equal(registration(payload, altered(calendar + '\n' + row)), null);
  assert.equal(registration(payload, altered(calendar.replace('08/2026', '09/2026'))), null);
  assert.equal(registration(payload, altered(calendar.replace('20/12/2026', '32/12/2026'))), null);
  assert.equal(registration(payload, altered(calendar.replace('03/01/2027', '19/12/2026'))), null);
  assert.equal(registration({ ...payload, later_publication_at: '2026-12-21' }, pages), null);
  assert.equal(registration({ ...payload, titulo: 'outro concurso' }, pages), null);
  assert.equal(registration(payload, [{ ...pages[0], text_content: 'unrelated' }, pages[1]]), null);
});
