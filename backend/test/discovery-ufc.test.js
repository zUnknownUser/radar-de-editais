'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { discover, roleExcerpt, areaExcerpt } = require('../src/discovery/official/ufc');
const { UFC_INDEX, ufcResource } = require('../src/discovery/official/ufc-urls');

const origin = 'https://progep.ufc.br';
const detail = origin + '/pt/edital-no-77-2027/';
const pdf = origin + '/wp-content/uploads/2027/05/sei-77445-edital-77-2027-1.pdf';
const category = 'Editais de Seleção para Professor Substituto e Visitante';
const label = 'Edital nº 77/2027';
const title = 'Professor Visitante – Campus da UFC em Fortaleza';
const head = `<span class="date">Data da publicação: 2 de maio de 2027.</span>
  <span class="publish"><a href="${UFC_INDEX}">${category}</a></span>`;
const summary = '(PDF 78 KB) – Seleção de Professor Visitante no Setor de Estudo e Vaga indicados neste Edital';
const card = `<div class="card"><div class="card-header"><h2><a href="${detail}">${label}</a></h2>${head}</div>
  <div class="card-content">${title} ${label} ${summary}</div></div>`;
const index = `<section><span class="current">${category}</span>
  ${card.replace(title, 'Professor Substituto')} ${card.replace(summary, 'Convocação')} ${card}</section>`;
const article = `<article><div class="post-title"><h2>${label}</h2>${head}</div>
  <p>${title}</p><p><a href="${pdf}">${label}</a> ${summary}</p>
  <p><a href="${origin}/wp-content/uploads/2027/05/perfil.pdf">Perfil do Candidato</a></p></article>`;
const area = 'Programa de Pós-Graduação em Matemática Combinatória';
const cover = `UNIVERSIDADE FEDERAL DO CEARÁ Rua Paulino Nogueira, 315, Bloco II - Bairro Benfica,
  Fortaleza/CE, CEP 60020-270 Telefone: 00000-0000 - https://ufc.br/
  Processo nº 23067.000000/2023-00 EDITAL Nº 77/2027 Seleção para Professor Visitante
  A Pró-Reitora de Gestão de Pessoas da Universidade Federal do Ceará, no uso de suas atribuições
  legais e estatutárias, torna público, para conhecimento dos interessados, que se acham abertas
  as inscrições para seleção de professor visitante para as coordenações, setores de estudo e
  vagas a seguir indicados: 1. Campus da UFC em Fortaleza
  1.1. Centro de Ciências Coordenação Setor de Estudo Vagas* Categoria Prazo Máximo do Contrato
  1.1.1. ${area} 01 (AC) Jovem Doutor`;

function collect(list = index, body = article, calls = [], report = () => {}) {
  return discover(async url => {
    calls.push(url);
    if (url === UFC_INDEX) return list;
    assert.equal(url, detail);
    return body;
  }, report);
}

test('UFC follows the visiting selection only and reconfirms literal cover evidence', async () => {
  const calls = [], reports = [];
  const [item] = await collect(index, article, calls, stats => reports.push(stats));
  assert.deepEqual(calls, [UFC_INDEX, detail]);
  assert.deepEqual(reports, [{ listed_cards: 3, supported_cards: 1, index_first_page_only: true }]);
  assert.equal(item.fields.pdf_url, pdf);
  assert.equal(item.fields.source_published_on, '2027-05-02');
  assert.equal(item.fields.issued_on, null);
  const payload = { ...item.fields, ...item.verify(cover) };
  assert.deepEqual(roleExcerpt(payload, cover), { label: 'Função', value: 'Professor Visitante', page: 1 });
  assert.equal(areaExcerpt(payload, cover).value, area);
  const different = 'Programa de Pós-Graduação em Física Física Teórica';
  assert.equal(item.verify(cover.replace(area, different)).area_excerpt, different);
  assert.equal(roleExcerpt({ ...payload, area_excerpt: 'Engenharia' }, cover), null);
  assert.equal(areaExcerpt({ ...payload, role_excerpt: 'Diretor' }, cover), null);
  assert.deepEqual(item.verify(cover.replace(area, 'Dado desconhecido')), { role_excerpt: 'Professor Visitante' });
  for (const changed of [cover.replace('77/2027', '78/2027'), cover.replace('torna público', 'não torna público'),
    cover.replace('Professor Visitante', 'Professor Substituto'), 'Retificação ' + cover]) {
    assert.equal(item.verify(changed), null);
    assert.equal(roleExcerpt(payload, changed), null);
  }
});

test('UFC rejects conflicting notices, dates, attachments, and non-opening acts', async () => {
  for (const changed of [article.replace(label, 'Edital nº 99/2027'), article.replace('2 de maio', '3 de maio'),
    article.replace('/05/', '/04/'), article.replace('edital-77-', 'edital-76-'),
    article.replace('</article>', `<a href="${pdf}">Outro ato</a></article>`),
    article.replace('</article>', '<p>Revogação</p></article>')]) {
    await assert.rejects(collect(index, changed), /DISCOVERY_LINK/);
  }
  const calls = [];
  await assert.rejects(collect(index.replaceAll(title, 'Retificação'), article, calls), /DISCOVERY_LINK/);
  assert.deepEqual(calls, [UFC_INDEX]);
  await assert.rejects(collect(index.replaceAll('edital-no-77-', 'edital-no-99-')), /DISCOVERY_LINK/);
});

test('UFC only permits canonical HTTPS resources in their own category', () => {
  assert.equal(ufcResource(origin + '/robots.txt', 'robots'), true);
  assert.equal(ufcResource(UFC_INDEX, 'html'), true);
  assert.equal(ufcResource(detail, 'html'), true);
  assert.equal(ufcResource(pdf, 'pdf'), true);
  for (const url of [detail, pdf + '?q=1', pdf + '#x', pdf.replace('https:', 'http:'),
    pdf.replace(origin, origin + '@example.org'), pdf.replace('/wp-content/', '/%2e%2e/'),
    pdf.replace('/05/', '/13/'), pdf.replace('2027-1.pdf', '2028-1.pdf')]) {
    assert.equal(ufcResource(url, 'pdf'), false);
  }
});
test('UFC remuneration is literal, page-cited and withheld when ambiguous', async () => {
  const { ufcDetails } = require('../src/discovery/official/ufc-details');
  const { excerpts } = require('../src/search/excerpts');
  const c = cover.replace(/Coordena.*Contrato/, 'COORDENA\u00c7\u00c3O SETOR DE ESTUDO VAGAS* CATEGORIA PRAZO M\u00c1XIMO DO CONTRATO') + ' 24 meses DA INSCRI\u00c7\u00c3O';
  const clause = '15. A remunera\u00e7\u00e3o do candidato, nos termos do artigo 2\u00ba da Resolu\u00e7\u00e3o n\u00ba 06/2024/CEPE e da Lei n\u00ba 13.325/2016, ser\u00e1 de: a) Jovem Doutor - R$ 14.579,19 (quatorze mil quinhentos e setenta e nove reais e dezenove centavos).';
  const page = clause + ' Edital 77/2027 (123) SEI 123 / pg. 2';
  const pages = [{ page_number: 1, text_content: c }, { page_number: 2, text_content: page }];
  const [item] = await collect();
  const payload = { ...item.fields, ...item.verify(c) };
  const expected = { label: 'Remunera\u00e7\u00e3o (Jovem Doutor)', value: 'Jovem Doutor - R$ 14.579,19 (quatorze mil quinhentos e setenta e nove reais e dezenove centavos)', page: 2 };
  const expectedRow = { label: 'Vagas, categoria e prazo m\u00e1ximo de contrato', value: '01 (AC) Jovem Doutor 24 meses', page: 1 };
  assert.deepEqual(ufcDetails(payload, pages), [expectedRow, expected]);
  assert.deepEqual(excerpts('ufc-ce', payload, pages).at(-2), expectedRow);
  assert.deepEqual(excerpts('ufc-ce', payload, pages).at(-1), expected);
  assert.deepEqual(ufcDetails({ ...payload, later_publication_at: '2027-05-03' }, pages), []);
  assert.deepEqual(ufcDetails({ ...payload, notice_id: '78/2027' }, pages), []);
  assert.deepEqual(ufcDetails(payload, [{ ...pages[0], text_content: c.replace('DA INSCRI', '1.1.2. Outra 01 (AC) Doutor 24 meses DA INSCRI') }, pages[1]]), []);
  assert.deepEqual(ufcDetails(payload, [{ ...pages[0], text_content: c.replace('Jovem Doutor', 'Doutor') }, pages[1]]), []);
  assert.deepEqual(ufcDetails(payload, [pages[0], { ...pages[1], text_content: page.replace('pg. 2', 'pg. 3') }]), [expectedRow]);
  assert.deepEqual(ufcDetails(payload, [pages[0], { ...pages[1], text_content: clause + ' ' + page }]), [expectedRow]);
  const annex = 'QUADRO ANEXO SISTEMATIZA PER\u00cdODO DAS INSCRI\u00c7\u00d5ES SETOR DE ESTUDO PER\u00cdODO DE INSCRI\u00c7\u00c3O Combinat\u00f3ria 01, 02 e 03 de junho de 2027 E-MAIL para Inscri\u00e7\u00e3o e informa\u00e7\u00f5es:';
  const withAnnex = page.replace('Edital 77/2027', annex + ' Edital 77/2027');
  const withPeriod = [pages[0], { ...pages[1], text_content: withAnnex }];
  const period = { label: 'Inscri\u00e7\u00f5es (per\u00edodo no edital)', value: 'Combinat\u00f3ria 01, 02 e 03 de junho de 2027', page: 2 };
  assert.deepEqual(ufcDetails(payload, withPeriod), [expectedRow, expected, period]);
  const withoutPay = [pages[0], { ...pages[1], text_content: withAnnex.replace(clause, "") }];
  assert.deepEqual(ufcDetails(payload, withoutPay), [expectedRow, period]);
  assert.deepEqual(excerpts("ufc-ce", payload, withoutPay).slice(-2), [expectedRow, period]);
  assert.deepEqual(excerpts('ufc-ce', payload, withPeriod).at(-1), period);
  assert.deepEqual(ufcDetails(payload, [pages[0], { ...pages[1], text_content: withAnnex.replace('Combinat\u00f3ria 01', 'at\u00f3ria 01') }]), [expectedRow, expected]);
  assert.deepEqual(ufcDetails(payload, [pages[0], { ...pages[1], text_content: withAnnex.replace(annex, annex + ' ' + annex) }]), [expectedRow, expected]);
});
