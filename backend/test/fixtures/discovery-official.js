'use strict';
// Synthetic markup, identifiers, counts and notices. No network requests.
const { FEDERAL_INDEX, UFOPA_INDEX } = require('../../src/discovery/official/urls');
const { selectSource } = require('../../src/discovery/sources');
const { PDFDocument } = require('pdf-lib');
const NEWS = 'https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/comunicado-receita-federal-publica-edital-de-concurso-para-a-carreira-tributaria-e-aduaneira';
const VIEWER = NEWS + '/edital.pdf/view';
const DOWNLOAD = NEWS + '/edital.pdf/@@download/file';
const TITLE = 'COMUNICADO: Receita Federal publica edital de concurso para a Carreira Tributária e Aduaneira';
const FEDERAL = 'receita-federal-2026';
const UFOPA = 'ufopa-pa';
const ufopaPdf = id => UFOPA_INDEX + 'publicacoes/' + id + '/download/';

function federalPages() {
  return new Map([
    ['https://www.gov.br/robots.txt', 'User-agent: *\nAllow: /\nCrawl-delay: 12'],
    [FEDERAL_INDEX, `<h2>Concurso Público para a Receita Federal 2026</h2><h2>Comunicados</h2>
      <div><h2><a href="/contrato">Contratação da banca</a></h2></div>
      <div><h2><a href="${NEWS}">${TITLE}</a></h2>
      <time datetime="2026-12-16T13:45:00-03:00">16/12/2026 13h45</time></div>`],
    [NEWS, `<h1>${TITLE}</h1><span class="documentPublished"><span class="value">16/12/2026 13h45</span></span>
      <div property="rnews:articleBody"><p>Foi publicado o edital de abertura do concurso público para provimento de
      <strong>8 vagas da Carreira Tributária e Aduaneira</strong>, sendo 3 para Auditor-Fiscal e 5 para Analista-Tributário.</p>
      <a href="${VIEWER}">Acesse aqui o edital</a><a href="/inscricoes">Inscrição</a></div>`],
    [VIEWER, `<div id="content-core"><a href="${DOWNLOAD}"><img src="pdf.png">Edital.pdf</a></div>`],
    [DOWNLOAD, `Outro ato. SECRETARIA-ADJUNTA SUBSECRETARIA DE GESTÃO CORPORATIVA
      EDITAL Nº 7, DE 15 DE DEZEMBRO DE 2026 CONCURSO PÚBLICO PARA PROVIMENTO DE VAGAS NOS QUADROS DA
      CARREIRA TRIBUTÁRIA E ADUANEIRA DA RECEITA FEDERAL DO BRASIL EDITAL Nº 7/2026 RFB
      O Subsecretário, em teste, torna pública a realização de concurso público para provimento de 8 vagas da
      Carreira Tributária e Aduaneira da Receita Federal do Brasil, sendo 3 vagas de Auditor-Fiscal da Receita Federal do Brasil
      (AFRFB) e 5 vagas de Analista-Tributário da Receita Federal do Brasil (ATRFB).`]
  ]);
}

function card(id, temporary) {
  const title = temporary
    ? 'Processo Seletivo Simplificado para Professor Substituto e Profissional Técnico Especializado em Língua de Sinais'
    : 'Concurso Público para Professor Efetivo';
  const label = temporary ? `EDITAL Nº ${id}/2026, DE 14 DE DEZEMBRO DE 2026` : `Edital ${id}/2026 - ${title}`;
  return `<article aria-labelledby="titulo-edital-${id}"><span>Edital nº 0${id}/2026</span>
    <h3 id="titulo-edital-${id}"><a href="/concursos/teste/">${title}</a></h3>
    <div><p>Edital de abertura</p><div><a href="/concursos/publicacoes/${id}/download/">${label}<span> (abre em nova aba)</span></a>
      <time datetime="2026-12-15T13:30:00-03:00">15/12/2026, 13:30</time><span>PDF</span></div></div>
    <div><p>Publicação mais recente</p><a href="/concursos/publicacoes/99/download/">Convocação de candidatos</a>
      <time datetime="2026-12-21T18:15:00-03:00">21/12/2026, 18:15</time><span>PDF</span></div></article>`;
}

function cover(id, temporary) {
  const role = 'Professor Substituto e Profissional Técnico Especializado em Língua de Sinais';
  const heading = temporary ? 'Processo seletivo simplificado para contratação temporária de ' + role :
    'Concurso público de provas e títulos para professor da carreira do magistério superior';
  const opening = temporary ? 'processo seletivo simplificado destinado à contratação temporária de ' + role :
    'concurso público de provas e títulos destinado ao provimento de cargos efetivos da carreira do magistério superior';
  return `Universidade Federal do Oeste do Pará Comissão Organizadora de Concurso Centro de Seleções e Concursos - CESCON
    Edital nº 0${id}/2026, de 14 de dezembro de 2026 ${heading} O órgão, em teste, torna pública a abertura de ${opening}.`;
}

function ufopaPages(ids = [8, 7]) {
  return new Map([
    ['https://concursos.ufopa.edu.br/robots.txt', null],
    [UFOPA_INDEX, `<div><h2 id="lista-editais">Editais</h2><p>${ids.length} editais</p></div>
      ${ids.map(id => card(id, id === 8)).join('')}`],
    ...ids.map(id => [ufopaPdf(id), cover(id, id === 8)])
  ]);
}

function offline(source, pages) {
  const calls = [], waits = [];
  async function request(url) {
    calls.push(url);
    if (!pages.has(url)) throw new Error('Unexpected URL');
    return pages.get(url) === null ? null : Buffer.from(pages.get(url));
  }
  const fetch = (options = {}) => selectSource(source).fetch({
    request, delay: async ms => { waits.push(ms); }, extract: async bytes => bytes.toString(), ...options
  });
  return { calls, waits, fetch };
}

async function pdf(contents) {
  const document = await PDFDocument.create();
  document.addPage([9000, 900]).drawText(contents.replace(/\s+/g, ' '), { size: 10, y: 800 });
  document.addPage().drawText('Exemplo ficticio - Matematica - Fracoes');
  return Buffer.from(await document.save());
}

module.exports = { FEDERAL, UFOPA, FEDERAL_INDEX, UFOPA_INDEX, NEWS, VIEWER, DOWNLOAD, ufopaPdf,
  federalPages, ufopaPages, offline, pdf };
