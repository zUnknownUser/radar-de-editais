'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { discover, citations } = require('../src/discovery/official/jaguariaiva');
const { INDEX, allowed } = require('../src/discovery/official/jaguariaiva-urls');

test('Jaguariaíva checks a different edition, opening, roles, later acts and dates', async () => {
  const detail = 'https://jaguariaiva.pr.gov.br/edital-de-abertura-processo-seletivo-simplificado-n-032-2027/';
  const pdf = 'https://jaguariaiva.pr.gov.br/wp-content/uploads/2027/05/2027-032-Edital-de-Abertura-das-Inscricoes.pdf';
  const title = 'Edital de Abertura – Processo Seletivo Simplificado N° 032/2027';
  const card = `<article class="category-pss-032-2027"><h3><a href="${detail}">${title}</a></h3>
    <span class="elementor-post-date">1 de maio de 2027</span></article>`;
  const content = `<link rel="canonical" href="${detail}"><div data-elementor-type="single-post" class="category-pss-032-2027">
    <h1>${title}</h1><time>maio 1, 2027</time><div class="wp-block-file">
    <a id="doc" href="${pdf}">2027-032 – Edital de Abertura das Inscrições</a>
    <a aria-describedby="doc" href="${pdf}">Baixar</a></div></div>`;
  const collect = (cards, body = content) => discover(async url => url === INDEX
    ? `<link rel="canonical" href="${INDEX}"><details><summary>PSS 2027</summary>${cards}</details>` : body, () => {});
  const [item] = await collect(card);
  const header = 'MUNICÍPIO DE JAGUARIAÍVA/PR PROCESSO SELETIVO SIMPLIFICADO Nº 032/2027 EDITAL Nº 032/2027 – EDITAL DE ABERTURA DAS INSCRIÇÕES Pág. ';
  const cover = header + '1 de 2 A Prefeitura Municipal de Jaguariaíva, Estado do Paraná, através de seu Prefeito Municipal torna público que estarão abertas as inscrições para o Processo Seletivo Simplificado nº 032/2027, visando a contratação de profissionais para MOTORISTA E MÉDICO por excepcional interesse público, visando exclusivamente a contratação temporária desses profissionais,';
  const payload = { ...item.fields, ...item.verify(cover) };
  assert.equal(payload.role_excerpt, 'MOTORISTA E MÉDICO');
  const dates = header + '2 de 2 Tabela 3: FASE DO PROCESSO SELETIVO SIMPLIFICADO DATA Publicação do edital 01/05/2027 Período de Inscrição e Upload dos Títulos 01/05/2027 a 07/05/2027 Aplicação da Prova Objetiva 20/05/2027 Divulgação do Gabarito Preliminar 21/05/2027';
  const cite = text => citations(payload, [{ text_content: cover, page_number: 1 }, { text_content: text, page_number: 2 }]);
  assert.deepEqual(cite(dates).map(r => r.page), [1, 2, 2]);
  const program = header + '2 de 2 ANEXO VII - CONTEÚDOS PROGRAMÁTICOS LÍNGUA PORTUGUESA PARA: MÉDICO Conteúdo Programático: ...';
  assert.equal(cite(program)[1].value, 'LÍNGUA PORTUGUESA PARA: MÉDICO');
  assert.equal(cite(program.replace('MÉDICO', 'PROFESSOR')).length, 1);
  assert.equal(cite(dates.replace('20/05', '32/05')).length, 1);
  assert.equal(cite(dates.replace('032/', '033/')).length, 1);
  assert.equal(item.verify(cover.replace('torna público', 'não torna público')), null);
  assert.equal(item.verify(cover.replace('MOTORISTA', 'NOME DESCONHECIDO')), null);
  await assert.rejects(collect(card + card.replace(title, 'Retificação')), /DISCOVERY_LINK/);
  await assert.rejects(collect(card.replace(title, 'Convocação')), /DISCOVERY_LINK/);
  await assert.rejects(collect(card, content.replaceAll('2027-032-', '2027-033-')), /DISCOVERY_LINK/);
  assert.equal(allowed(pdf.replace('.br/', '.br.example/'), 'pdf'), false);
});
