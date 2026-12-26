'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyCandidate } = require('../src/discovery/classify');
const olimpia = require('../src/discovery/olimpia');
const iguape = require('../src/discovery/iguape');

const opening = 'Edital de abertura do concurso público 01/2026';

test('explicit title evidence gives a versioned triage hint, without dates or registration claims', () => {
  for (const titulo of [opening, 'CONCURSO P&Uacute;BLICO / Abertura das inscri&ccedil;&otilde;es',
    'Edital de abertura\u00a0do Concurso P&#250;blico', opening.normalize('NFD')]) {
    assert.deepEqual(classifyCandidate({ titulo, situacao: 'Aberto' }), {
      version: 1, kind: 'opening_hint', signals: [
        { field: 'titulo', code: 'public_competition' },
        { field: 'titulo', code: 'opening' }
      ]
    });
  }
  const selection = classifyCandidate({ titulo: 'Processo Seletivo Simplificado – Edital de Abertura' });
  assert.equal(selection.kind, 'opening_hint');
  assert.equal(selection.signals[0].code, 'selection');
});

test('status, dates, query windows, generic titles and quoted openings are insufficient', () => {
  for (const titulo of [null, 'Edital de abertura', 'Concurso Público nº 01/2027', 'Processo seletivo',
    'Abertura de inscrições', 'Concurso Público com inscrições abertas']) {
    const hint = classifyCandidate({
      titulo, situacao: 'Em andamento', descricao: opening, dataPostagem: '2026-12-26',
      queryYears: [2025, 2026, 2027], last_seen_at: '2026-12-26'
    });
    assert.equal(hint.kind, 'uncertain');
  }
  for (const situacao of ['Concluído', 'Encerrada', 'Suspenso', 'Cancelado', 'Inscrições encerradas']) {
    const hint = classifyCandidate({ titulo: opening, situacao });
    assert.equal(hint.kind, 'uncertain');
    assert.deepEqual(hint.signals.at(-1), { field: 'situacao', code: 'closed_status' });
  }
  for (const situacao of ['Cancelamento', 'Homologação']) {
    assert.equal(classifyCandidate({ titulo: opening, situacao }).kind, 'uncertain');
  }
});

test('later acts take precedence over quoted opening notices', () => {
  for (const act of ['Retificação', 'Convocação', 'Homologação', 'Gabarito', 'Resultado final',
    'Aviso de prorrogação', 'Retificado o', 'Reabertura', 'Errata', 'Suspensão', 'Cancelamento',
    'Suspende o', 'Cancela o', 'Revoga o', 'Anula o']) {
    assert.equal(classifyCandidate({ titulo: act + ' – ' + opening, situacao: 'Aberto' }).kind, 'follow_up');
  }
  assert.equal(classifyCandidate({ titulo: opening + ' – inscrições prorrogadas' }).kind, 'follow_up');
  const hint = classifyCandidate({ titulo: opening, descricao: '<p>Edital de convoca&#xE7;&#227;o para provas</p>' });
  assert.equal(hint.kind, 'follow_up');
  assert.deepEqual(hint.signals, [{ field: 'descricao', code: 'follow_up' }]);
  assert.equal(classifyCandidate({ titulo: opening, descricao: 'Edital nº 02 – Convocação para prova' }).kind, 'follow_up');
  for (const descricao of ['O resultado será publicado após a prova.', 'Anexo II – minuta do contrato',
    'É vedada contratação sem concurso público.']) {
    assert.equal(classifyCandidate({ titulo: opening, descricao }).kind, 'opening_hint');
  }
});

test('explicit absence and sample notices override apparent openings without returning raw descriptions', () => {
  for (const descricao of ['<p>N&atilde;o houve concurso público nos últimos cinco anos.</p>',
    'Não foram realizados concursos', 'Declaração de inexistência de processo seletivo', 'Não há concurso']) {
    assert.deepEqual(classifyCandidate({ titulo: opening, descricao }), {
      version: 1, kind: 'negative', signals: [{ field: 'descricao', code: 'absence' }]
    });
  }
  const descricao = 'x'.repeat(32000) + ' Documento de demonstração';
  assert.deepEqual(classifyCandidate({ titulo: opening, descricao, situacao: 'Aberto' }), {
    version: 1, kind: 'negative', signals: [{ field: 'descricao', code: 'sample' }]
  });
  assert.equal(classifyCandidate({ titulo: 'Minuta – ' + opening }).kind, 'negative');
});

test('other competitions are distinguished from job titles with similar words', () => {
  for (const titulo of ['Concurso estudantil', 'Concurso cultural', 'Concurso Público de Fotografia']) {
    assert.equal(classifyCandidate({ titulo: 'Edital de abertura – ' + titulo }).kind, 'other');
  }
  assert.equal(classifyCandidate({ titulo: opening + ' para Analista de Projetos' }).kind, 'opening_hint');
});

test('both adapters retain the original payload and fingerprint regardless of the hint', () => {
  const payload = { titulo: opening, descricao: '<p>Minuta</p>', situacao: 'Em andamento' };
  const [first] = olimpia.parseSnapshot(JSON.stringify([payload]));
  const [second] = iguape.parseSnapshot(JSON.stringify({ dados: [payload] }));
  Object.freeze(first.payload);
  assert.equal(classifyCandidate(first.payload).kind, 'negative');
  assert.deepEqual(first.payload, payload);
  assert.deepEqual(first, second);
  assert.deepEqual(classifyCandidate(first.payload), classifyCandidate(second.payload));
});
