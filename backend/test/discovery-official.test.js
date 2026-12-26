'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { FEDERAL, UFOPA, FEDERAL_INDEX, UFOPA_INDEX, NEWS, VIEWER, DOWNLOAD, ufopaPdf,
  federalPages, ufopaPages, offline } = require('./fixtures/discovery-official');
const { documentEvidence } = require('../src/discovery/official/evidence');
const { selectSource } = require('../src/discovery/sources');

test('federal opening requires all reviewed links and matching job counts on the same page', async () => {
  const pages = federalPages();
  const { calls, waits, fetch } = offline(FEDERAL, pages);
  const receipts = [];
  const [record] = await fetch({ onResource: r => receipts.push(r) });
  assert.deepEqual(calls, [...pages.keys()]);
  assert.deepEqual(waits, [12000, 12000, 12000, 12000]);
  assert.equal(record.payload.notice_id, '7/2026 RFB');
  assert.equal(record.payload.vacancies, 8);
  assert.equal(record.payload.issued_on, '2026-12-15');
  assert.equal(record.payload.source_published_on, '2026-12-16');
  assert.equal(record.payload.pdf_sha256, createHash('sha256').update(pages.get(DOWNLOAD)).digest('hex'));
  const evidence = responses => documentEvidence(selectSource(FEDERAL), record.payload, record.fingerprint, responses);
  assert.equal(evidence(receipts).document.url, DOWNLOAD);
  assert.equal(evidence(receipts.filter(r => r.url !== VIEWER)), null);
  assert.equal(evidence([...receipts, receipts.at(-1)]), null);
  assert.equal(documentEvidence(selectSource(), record.payload, record.fingerprint, receipts), null);
  pages.set(NEWS, '<!--New layout-->' + pages.get(NEWS));
  assert.equal((await fetch())[0].fingerprint, record.fingerprint);
  pages.set(DOWNLOAD, pages.get(DOWNLOAD) + '\n');
  assert.notEqual((await fetch())[0].fingerprint, record.fingerprint);
});

test('contract, unrelated viewer, ambiguous anchors, incorrect DOU act or inconsistent counts fail closed', async () => {
  for (const [url, from, to] of [
    [FEDERAL_INDEX, 'publica edital', 'convoca para o edital'],
    [FEDERAL_INDEX, 'publica edital', 'formaliza contratação'],
    [FEDERAL_INDEX, 'href="' + NEWS, 'data-href="' + NEWS],
    [NEWS, '16/12/2026', '17/12/2026'],
    [NEWS, VIEWER, VIEWER.replace('dezembro', 'janeiro')],
    [NEWS, '8 vagas', '9 vagas'],
    [NEWS, 'Foi publicado', 'Retificação do que foi publicado'],
    [NEWS, 'Foi publicado', 'Não foi publicado'],
    [VIEWER, DOWNLOAD, DOWNLOAD + '?redirect=1'],
    [VIEWER, '</div>', '<a href="' + DOWNLOAD + '">Edital.pdf</a></div>'],
    [DOWNLOAD, 'EDITAL Nº 7,', 'RETIFICAÇÃO DO EDITAL Nº 7,'],
    [DOWNLOAD, 'torna pública', 'não torna pública'],
    [DOWNLOAD, '7/2026 RFB', '8/2026 RFB'],
    [DOWNLOAD, '3 vagas', '4 vagas'],
    [DOWNLOAD, '15 DE DEZEMBRO', '17 DE DEZEMBRO']
  ]) {
    const pages = federalPages();
    pages.set(url, pages.get(url).replace(from, to));
    const run = offline(FEDERAL, pages);
    await assert.rejects(run.fetch(), /DISCOVERY_LINK/, from);
    assert.equal(run.calls.at(-1), url);
  }
});

test('UFOPA treats selection separately, prioritizes permanent posts and never follows later acts', async () => {
  const pages = ufopaPages();
  const { calls, waits, fetch } = offline(UFOPA, pages);
  const records = await fetch();
  assert.deepEqual(calls.slice(1), [UFOPA_INDEX, ufopaPdf(7), ufopaPdf(8)]);
  assert.deepEqual(waits, [10000, 10000, 10000]);
  assert.deepEqual(records.map(r => r.payload.selection_type), ['public_competition', 'temporary_selection']);
  assert.equal(records[1].payload.notice_id, '8/2026');
  assert.doesNotMatch(JSON.stringify(records), /Convocação|99\/download/);
  pages.set(UFOPA_INDEX, pages.get(UFOPA_INDEX).replaceAll('/99/download/', '/7/download/'));
  assert.equal((await fetch())[0].payload.later_publication_at, '2026-12-21T18:15:00-03:00');
  const many = Array.from({ length: 12 }, (_, i) => i + 1);
  assert.equal((await offline(UFOPA, ufopaPages(many)).fetch()).length, 12);
});

test('UFOPA rejects incomplete listings, disguised links, swaps, retifications, and conflicting issue dates', async () => {
  for (const [from, to] of [
    ['2 editais', '3 editais'], ['<article', '<a rel="next" href="/next">Mais</a><article'],
    ['Edital de abertura', 'Convocação'], ['Edital de abertura', '<span hidden>Edital de abertura</span>'],
    ['Edital de abertura', '<script>Edital de abertura</script>'],
    ['EDITAL Nº 8/2026', 'Retificação do EDITAL Nº 8/2026'],
    ['EDITAL Nº 8/2026', 'EDITAL Nº 7/2026'], ['14 DE DEZEMBRO', '31 DE NOVEMBRO'],
    ['14 DE DEZEMBRO', '13 DE DEZEMBRO'], ['15/12/2026', '01/12/2026'],
    ['/8/download/', '/7/download/'], ['/8/download/', '/8/download/#x'],
    ['/8/download/', '/../../8/download/'], ['href="/concursos/publicacoes/8', 'href="https://evil.invalid/8'],
    ['href="/concursos/publicacoes/8', 'href="/" href="/concursos/publicacoes/8']
  ]) {
    const pages = ufopaPages();
    pages.set(UFOPA_INDEX, pages.get(UFOPA_INDEX).replace(from, to));
    await assert.rejects(offline(UFOPA, pages).fetch(), /DISCOVERY_LINK/, from);
  }
  const pages = ufopaPages();
  const original = pages.get(ufopaPdf(8));
  for (const bad of [pages.get(ufopaPdf(7)), original.replace('08/2026', '07/2026'),
    original.replace('Edital nº', 'Resultado do Edital nº'), original.replace('torna pública', 'não torna pública'),
    original.replace('Universidade Federal', 'Outra Universidade'), original.replace('14 de dezembro', '12 de dezembro')]) {
    pages.set(ufopaPdf(8), bad);
    await assert.rejects(offline(UFOPA, pages).fetch(), /DISCOVERY_LINK/);
  }
});

test('robots or cancellation prevents the next request and does not grant a cross-host exception', async () => {
  for (const rule of [null, 'User-agent: *\nDisallow: /', '<html>erro</html>', 'User-agent: *\nCrawl-delay: 1000']) {
    const pages = federalPages();
    pages.set('https://www.gov.br/robots.txt', rule);
    const run = offline(FEDERAL, pages);
    await assert.rejects(run.fetch(), /DISCOVERY_ROBOTS/);
    assert.equal(run.calls.length, 1);
  }
  const pages = ufopaPages();
  pages.set('https://concursos.ufopa.edu.br/robots.txt', 'User-agent: *\nDisallow: /concursos/publicacoes/');
  const blocked = offline(UFOPA, pages);
  await assert.rejects(blocked.fetch(), /DISCOVERY_ROBOTS/);
  assert.equal(blocked.calls.length, 2);
  const run = offline(FEDERAL, federalPages());
  const controller = new AbortController();
  await assert.rejects(run.fetch({ signal: controller.signal, delay: async () => controller.abort() }), /abort/i);
  assert.equal(run.calls.length, 1);
});
