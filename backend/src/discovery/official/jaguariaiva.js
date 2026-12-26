'use strict';
const { find, fold, one, parse, requireMatch, text } = require('./html');
const { issueDay, validDay } = require('./dates');
const { INDEX, detailMatches, linked } = require('./jaguariaiva-urls');

const TITLE = /^edital de abertura [–-] processo seletivo simplificado n[º°] (\d{1,4}\/20\d\d)$/;
const HEADER = /^municipio de jaguariaiva\/pr processo seletivo simplificado nº (\d{1,4}\/20\d\d) edital nº (\d{1,4}\/20\d\d) [–-] edital de abertura das inscricoes pag\. (\d+) de (\d+) /;
const LEAD = /^a prefeitura municipal de jaguariaiva, estado do parana, atraves de seu prefeito municipal torna publico que estarao abertas as inscricoes para o processo seletivo simplificado nº (\d{1,4}\/20\d\d), visando a contratacao de profissionais para ([a-z, ]{3,200}) por excepcional interesse publico, visando exclusivamente a contratacao temporaria desses profissionais,/;
const roles = new Set(['agente de limpeza e conservacao', 'auxiliar de servicos administrativos', 'coveiro',
  'educador social', 'eletricista predial', 'fonoaudiologo', 'psicologo', 'medico', 'enfermeiro',
  'tecnico de enfermagem', 'assistente social', 'motorista', 'nutricionista', 'professor', 'fisioterapeuta',
  'farmaceutico', 'dentista', 'auxiliar administrativo', 'pedagogo', 'agente comunitario de saude']);

function page(html, url) {
  // The template repeats a non-link display hint on one decorative image.
  const root = parse(html.replace('<img fetchpriority="high" class="pmj-slide active"', '<img class="pmj-slide active"'));
  requireMatch(!find(root, 'base').length && one(find(root, 'link', el => el.attrs.rel === 'canonical')).attrs.href === url);
  return root;
}

function roleList(value) {
  return value.replace(/ e ([a-z ]+)$/, (tail, last) => roles.has(last) ? ', ' + last : tail).split(', ');
}

function verify(cover, fields) {
  const raw = cover.normalize('NFC').trim().replace(/\s+/g, ' ');
  const value = fold(raw);
  const header = HEADER.exec(value);
  if (!header || header[1] !== fields.notice_id || header[2] !== fields.notice_id || header[3] !== '1' ||
      +header[4] < 1 || +header[4] > 500) return null;
  const lead = LEAD.exec(value.slice(header[0].length));
  if (!lead || lead[1] !== fields.notice_id) return null;
  const list = roleList(lead[2]);
  if (!list.every(role => roles.has(role)) || new Set(list).size !== list.length) return null;
  const start = header[0].length + lead[0].indexOf(lead[2]);
  const role_excerpt = raw.slice(start, start + lead[2].length);
  return fold(role_excerpt) === lead[2] ? { role_excerpt } : null;
}

function detail(html, item) {
  const root = page(html, item.detail_url);
  const post = one(find(root, 'div', el => el.attrs['data-elementor-type'] === 'single-post'));
  const [number, year] = item.notice_id.split('/');
  requireMatch(text(one(find(post, 'h1'))) === item.titulo &&
    post.attrs.class.split(' ').includes('category-pss-' + number + '-' + year));
  const date = /^([a-z]+) (\d{1,2}), (20\d\d)$/.exec(fold(text(find(post, 'time')[0])));
  requireMatch(date && issueDay(date[2] + ' de ' + date[1] + ' de ' + date[3]) === item.source_published_on);
  const file = one(find(post, 'div', el => el.attrs.class === 'wp-block-file'));
  const links = find(file, 'a');
  requireMatch(links.length === 2 && links.every(el => el.closed) && text(links[1]) === 'Baixar' &&
    links[0].attrs.href === links[1].attrs.href && links[0].attrs.id &&
    links[1].attrs['aria-describedby'] === links[0].attrs.id);
  const opening_label = text(links[0]).replace('&#8211;', '–');
  requireMatch(fold(opening_label) === year + '-' + number + ' – edital de abertura das inscricoes');
  const fields = { ...item, opening_label, pdf_url: links[0].attrs.href, issued_on: null, later_publication_at: null };
  requireMatch(linked(fields));
  return { fields, verify: cover => verify(cover, fields) };
}

async function discover(html, report) {
  const root = page(await html(INDEX), INDEX);
  const sections = find(root, 'details').filter(el => /^pss 20\d\d$/.test(fold(text(one(find(el, 'summary'))))));
  requireMatch(sections.length);
  const year = el => text(one(find(el, 'summary'))).slice(-4);
  const latest = one(sections.filter(el => +year(el) === Math.max(...sections.map(year))));
  const cards = find(latest, 'article');
  const candidates = [];
  let rejected = 0;
  for (const card of cards) {
    const link = one(find(one(find(card, 'h3')), 'a'));
    const titulo = text(link);
    const match = TITLE.exec(fold(titulo));
    if (!match) continue;
    const notice_id = match[1];
    const category = 'category-pss-' + notice_id.replace('/', '-');
    requireMatch(card.closed && notice_id.endsWith(year(latest)) && card.attrs.class.split(' ').includes(category) &&
      detailMatches(link.attrs.href, notice_id));
    // Do not follow subsequent acts, even on the same municipal portal.
    if (cards.some(other => other !== card && other.attrs.class.split(' ').includes(category))) {
      rejected++;
      continue;
    }
    const date = one(find(card, 'span', el => el.attrs.class === 'elementor-post-date'));
    candidates.push({ titulo, notice_id, selection_type: 'temporary_selection',
      detail_url: link.attrs.href, source_published_on: issueDay(fold(text(date))) });
  }
  report({ listed_cards: cards.length, supported_cards: candidates.length, rejected_cards: rejected });
  requireMatch(candidates.length);
  const documents = [];
  for (const item of candidates) documents.push(detail(await html(item.detail_url), item));
  return documents;
}

const calendar = /Tabela 3: FASE DO PROCESSO SELETIVO SIMPLIFICADO DATA Publicação do edital (\d\d\/\d\d\/20\d\d) (Período de Inscrição e Upload dos Títulos (\d\d\/\d\d\/20\d\d) a (\d\d\/\d\d\/20\d\d)) /;
const exam = / (Aplicação da Prova Objetiva (\d\d\/\d\d\/20\d\d)) Divulgação do Gabarito Preliminar /;
const day = value => validDay(value.split('/').reverse().join('-'));
const vacancyHeader = 'ANEXO I – DAS VAGAS DISPONÍVEIS Função Escolaridade e/ou outros requisitos exigidos para a contratação (1) Carga horária semanal (2) Vagas disponíveis (3) Valor inicial R$ (4) ';
const vacancy = /^([A-Za-zÀ-ÿ ]{3,60}) Ensino (?:Fundamental [Ii]ncompleto|Fundamental [Cc]ompleto|Médio Completo(?: e Curso de Eletricista)?|Superior completo e habilitação legal para o exercício da profissão de ([A-Za-zÀ-ÿ ]{3,35})) [1-4]\d[h] (?:\d{1,3}\+CR|CR) [1-9]\d{0,2}(?:\.\d{3})?,\d{2} /;

function vacancyRows(raw, page, expected) {
  let remaining = raw.slice(raw.indexOf(vacancyHeader) + vacancyHeader.length);
  const rows = [];
  for (const role of expected) {
    const match = vacancy.exec(remaining);
    if (!match || fold(match[1]) !== role || (match[2] && fold(match[2]) !== role)) return [];
    rows.push({ label: 'Função, requisitos, jornada, vagas e valor inicial (R$)', value: match[0].trim(), page });
    remaining = remaining.slice(match[0].length);
  }
  return remaining.startsWith('Referências:') ? rows : [];
}

// A bare "PARA" can continue a previous section. Cite only the headings
// that name both the subject and the roles on the same page.
function subjects(raw, page, expected) {
  const heading = /(?:^| )((?:LÍNGUA PORTUGUESA|CONHECIMENTOS GERAIS|CONHECIMENTOS ESPECÍFICOS|MATEMÁTICA) PARA: ([A-ZÁÀÂÃÉÊÍÓÔÕÚÇ, ]{3,165})) Conteúdo Programático:/g;
  const found = [];
  for (const match of raw.matchAll(heading)) {
    const jobs = roleList(fold(match[2]));
    if (jobs.every(role => expected.includes(role)) && new Set(jobs).size === jobs.length) {
      found.push({ label: 'Matéria e funções (trecho do programa)', value: match[1], page });
    }
  }
  return found;
}

function citations(payload, pages) {
  const header = HEADER.exec(fold(pages[0].text_content));
  if (!linked(payload) || payload.selection_type !== 'temporary_selection' || !header || +header[4] !== pages.length ||
      !payload.role_excerpt || verify(pages[0].text_content, payload)?.role_excerpt !== payload.role_excerpt) return [];
  const result = [{ label: 'Funções temporárias', value: payload.role_excerpt, page: 1 }];
  if (payload.later_publication_at) return result;
  const expected = roleList(fold(payload.role_excerpt));
  const timelines = [];
  const tables = [];
  const programs = [];
  for (const { page_number: page, text_content } of pages.slice(1)) {
    const raw = text_content.normalize('NFC').trim().replace(/\s+/g, ' ');
    const head = HEADER.exec(fold(raw));
    if (!head || head[1] !== payload.notice_id || head[2] !== payload.notice_id ||
        +head[3] !== page || +head[4] !== pages.length) continue;
    if (calendar.test(raw)) timelines.push({ raw, page });
    if (raw.includes(vacancyHeader)) tables.push({ raw, page });
    if (raw.includes('ANEXO VII - CONTEÚDOS PROGRAMÁTICOS ')) programs.push({ raw, page });
  }
  if (timelines.length === 1) {
    const { raw, page } = timelines[0];
    const period = calendar.exec(raw);
    const test = exam.exec(raw);
    try {
      if (day(period[1]) === payload.source_published_on && day(period[3]) >= day(period[1]) &&
          day(period[4]) >= day(period[3]) && raw.split('Aplicação da Prova Objetiva').length === 2 &&
          test && day(test[2]) > day(period[4])) {
        result.push({ label: 'Inscrições no edital de abertura', value: period[2], page },
          { label: 'Prova prevista no edital de abertura', value: test[1], page });
      }
    } catch { /* Omit inconsistent calendar dates. */ }
  }
  if (tables.length === 1) {
    const { raw, page } = tables[0];
    result.push(...vacancyRows(raw, page, expected));
  }
  if (programs.length === 1) {
    const { raw, page } = programs[0];
    const program = raw.split('ANEXO VII - CONTEÚDOS PROGRAMÁTICOS ');
    if (program.length === 2) result.push(...subjects(program[1], page, expected));
  }
  return result;
}

module.exports = { discover, citations };
