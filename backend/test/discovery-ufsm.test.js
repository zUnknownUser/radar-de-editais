'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { selectSource } = require('../src/discovery/sources');
const { documentEvidence } = require('../src/discovery/official/evidence');
const { excerpts } = require('../src/search/excerpts');

test('UFSM binds a new issue to its article, detail, gazette and page, even among unrelated acts', async () => {
  const selected = selectSource('ufsm-rs');
  const base = 'https://www.ufsm.br/pro-reitorias/progep';
  const news = base + '/2027/03/01/abertura-de-edital-de-concurso-publico-para-docentes-do-magisterio-superior-na-ufsm-02-vagas';
  const detail = base + '/editais/43-2027';
  const pdf = 'https://www.ufsm.br/app/uploads/sites/341/2027/03/Edital-N.-43.2027-DOU-de-01.03.2027-s.3-p.31-a-40.pdf';
  const title = 'Abertura de Edital de Concurso Público para Docentes do Magistério Superior na UFSM – 02 vagas';
  const cover = 'Nº 20, segunda-feira, 1 de março de 2027 ISSN 1677-7069 Seção 3 RETIFICAÇÃO DE OUTRO ATO ' +
    'EDITAL UFSM Nº 43, DE 1 DE MARÇO DE 2027 CONCURSO PÚBLICO PARA DOCENTES DO MAGISTÉRIO SUPERIOR ' +
    'A Reitora da Universidade Federal de Santa Maria, torna pública a abertura das inscrições para concurso público ' +
    'destinado ao provimento de cargos da Carreira de Magistério Superior da Universidade Federal de Santa Maria, ' +
    'na Classe A, com a denominação de Professor Assistente, Nível 1, nas condições previstas neste Edital. ' +
    '2. QUADRO DE VAGAS .Área do Concurso .Regime de Trabalho .Ciências da Saúde/ Medicina .Dedicação Exclusiva ' +
    '.Total de vagas oferecidas no edital . .Professor Assistente do Magistério Superior .02 .01 3. DAS INSCRIÇÕES ...';
  const pages = new Map([
    ['https://www.ufsm.br/robots.txt', 'User-agent: *\nDisallow: /wp-content'],
    [selected.endpoint, `<h1>Categoria: Notícias</h1><article class="category-noticias"><a href="${news}">${title}</a></article>
      <article class="category-noticias"><a href="https://invalid.example/">Convocação</a></article>`],
    [news, `<h1 class="entry-title">${title}</h1><article class="category-noticias">
      <time class="published" datetime="2027-03-01T09:00:00-03:00">01/03/2027</time>
      <div class="noticia-conteudo"><p>A Universidade Federal de Santa Maria informa que, no período de 01/03/2027 a 31/03/2027,
      estarão abertas as inscrições de Concurso Público para 02 (duas) vagas de Professor da Carreira de Magistério Superior
      (Edital UFSM N. 43/2027).</p><p>Edital UFSM N. 43/2027, publicado no endereço eletrônico: ${detail}</p></div></article>`],
    [detail, `<article class="type-editais"><h4>Concurso: 43/2027 – Concurso Docente para Professor da Carreira do Magistério Superior</h4>
      <table class="arquivos"><tr><td><a href="${pdf}">Edital de abertura publicado no Diário Oficial da União (pdf - 1 MB)</a>
      </td><td>Edital</td><td>01/03/2027 11:21</td></tr></table></article>`],
    [pdf, cover]
  ]);
  const receipts = [];
  const fetch = () => selected.fetch({ request: async url => Buffer.from(pages.get(url)), delay: async () => {},
    extract: async bytes => bytes.toString(), onResource: r => receipts.push(r) });
  const [{ payload, fingerprint }] = await fetch();
  assert.equal(documentEvidence(selected, payload, fingerprint, receipts).responses.length, 5);
  assert.equal(documentEvidence(selected, payload, fingerprint, receipts.filter(r => r.url !== detail)), null);
  const cite = text_content => excerpts(selected.source, payload, [{ page_number: 1, text_content }]);
  assert.deepEqual(cite(cover).map(e => e.value), ['Professor Assistente do Magistério Superior', 'Ciências da Saúde/ Medicina']);
  for (const altered of [cover.replace('Nº 43', 'Nº 42'), cover.replace('torna pública', 'não torna pública'),
    cover.replace('Medicina', 'Outro Setor'), cover.replace('abertura das inscrições', 'convocação')]) {
    assert.deepEqual(cite(altered), []);
  }
  pages.set(detail, pages.get(detail).replace('www.ufsm.br', 'www.ufsm.br.example'));
  await assert.rejects(fetch(), /DISCOVERY_LINK/);
});
