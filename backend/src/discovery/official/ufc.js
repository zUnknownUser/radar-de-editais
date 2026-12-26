'use strict';

const { parse, find, one, text, fold, requireMatch } = require('./html');
const { issueDay } = require('./dates');
const { UFC_INDEX, matchesDetail, matchesFile, ufcResource } = require('./ufc-urls');

const TITLE = 'professor visitante – campus da ufc em fortaleza';
const NOTICE = /^edital nº ([1-9]\d{0,4}\/20\d\d)$/;
const OPENING = /^edital nº ([1-9]\d{0,4}\/20\d\d) \(pdf \d+(?:,\d+)? kb\) – selecao de professor visitante no setor de estudo e vagas? indicados neste edital$/;
const OTHER_ACT = /\b(?:retifica|revoga|convoca|homologa|resultad|prorroga|comunicado|suspens|cancela|anula|errata|gabarito|classifica|nomea|minuta|demonstracao)/;
const CATEGORY = 'editais de selecao para professor substituto e visitante';

function meta(header) {
  const heading = one(find(header, 'h2'));
  const id = NOTICE.exec(fold(text(heading)))?.[1];
  const stamp = one(find(header, 'span', n => n.attrs.class === 'date'));
  const date = /^data da publicacao: (.+?)\.?$/.exec(fold(text(stamp)))?.[1];
  requireMatch(id && date);
  const published = issueDay(date);
  requireMatch(published.startsWith(id.slice(-4) + '-'));
  const category = one(find(header, 'span', n => n.attrs.class === 'publish'));
  one(find(category, 'a', a => a.attrs.href === UFC_INDEX && fold(text(a)) === CATEGORY));
  return { heading, id, published };
}

function visitor(card) {
  requireMatch(card.closed);
  const description = fold(text(one(find(card, 'div', n => n.attrs.class === 'card-content'))));
  // This index mixes visiting and substitute positions, including revoked notices.
  if (!description.startsWith(TITLE + ' ') || OTHER_ACT.test(description)) return null;
  const { heading, id, published } = meta(one(find(card, 'div', n => n.attrs.class === 'card-header')));
  const link = one(find(heading, 'a'));
  const url = link.attrs.href;
  const summary = description.slice(TITLE.length + 1).split(' perfil do candidato ')[0];
  requireMatch(matchesDetail(url, id) && text(link) === text(heading) && OPENING.exec(summary)?.[1] === id);
  return { url, id, published, summary };
}

function detail(body, expected) {
  const article = one(find(parse(body), 'article'));
  const info = meta(one(find(article, 'div', n => n.attrs.class === 'post-title')));
  requireMatch(info.id === expected.id && info.published === expected.published);
  const paragraphs = find(article, 'p');
  const [title, opening, ...extra] = paragraphs;
  requireMatch(title?.closed && opening?.closed && fold(text(title)) === TITLE &&
    fold(text(opening)) === expected.summary && !OTHER_ACT.test(fold(text(article))));
  // Links to profile annexes are never downloaded. Reject ambiguous other attachments.
  const link = one(find(opening, 'a'));
  const notices = find(article, 'a', a => NOTICE.test(fold(text(a))) || ufcResource(a.attrs.href, 'pdf'));
  requireMatch(one(notices) === link);
  requireMatch(NOTICE.exec(fold(text(link)))?.[1] === info.id && !find(title, 'a').length);
  for (const p of extra) {
    const links = find(p, 'a');
    requireMatch(p.closed && links.length && links.every(a => a.closed && fold(text(a)) === 'perfil do candidato'));
  }
  const pdf_url = link.attrs.href;
  requireMatch(matchesFile(pdf_url, info.id, info.published));
  const fields = {
    titulo: text(title), selection_type: 'temporary_selection', notice_id: info.id,
    opening_label: text(link), source_published_on: info.published, detail_url: expected.url, pdf_url,
    issued_on: null, later_publication_at: null
  };
  return { fields, verify: cover => verifyCover(fields, cover) };
}

// The process number predates some notices. Only the explicit notice identifier
// and the uninterrupted opening clause establish the match. No current status is inferred.
const HEADER = /^universidade federal do ceara rua paulino nogueira, 315, bloco ii - bairro benfica, fortaleza\/ce, cep 60020-270 telefone: [0-9-]{8,15} - https?:\/\/ufc\.br\/ processo nº 23067\.\d{6}\/20\d\d-\d\d edital n ?[oº] ([1-9]\d{0,4}\/20\d\d) selecao para (professor visitante) /;
const CLAUSE = 'a pro-reitora de gestao de pessoas da universidade federal do ceara, no uso de suas atribuicoes legais e estatutarias, torna publico, para conhecimento dos interessados, que se acham abertas as inscricoes para selecao de professor visitante para as coordenacoes, setores de estudo e vagas a seguir indicados: 1. campus da ufc em fortaleza ';

// PDF text joins these adjacent columns. Quote both together, without guessing
// their boundary or returning arbitrary names from an unfamiliar table.
const FIRST_ROW = /^1\.\d{1,2}\. centro de (?:ciencias|tecnologia) coordenacao setor de estudo vagas\* categoria prazo (?:maximo|total) do contrato 1\.\d{1,2}\.\d{1,2}\.? ([a-z, -]{10,180}) \d\d \([a-z]{2,3}\) /;
const programs = ['matematica', 'modelagem e metodos quantitativos', 'ciencia da computacao', 'fisica',
  'estatistica', 'quimica', 'engenharia civil', 'engenharia eletrica', 'engenharia de transportes'];
const disciplines = new Set([
  'combinatoria', 'geometria', 'algebra', 'analise', 'probabilidade', 'estatistica', 'matematica aplicada',
  'otimizacao', 'algoritmos e otimizacao', 'ciencia da computacao - algoritmos e otimizacao',
  'ciencia de dados', 'inteligencia artificial', 'sistemas de informacao', 'engenharia de software',
  'fisica teorica', 'fisica experimental', 'quimica organica', 'quimica inorganica', 'infraestrutura de transportes'
]);

function knownArea(value) {
  const prefixes = programs.map(program => 'programa de pos-graduacao em ' + program + ' ');
  prefixes.push('instituto nacional de ciencia e tecnologia em infraestrutura ');
  return prefixes.some(prefix => value.startsWith(prefix) && disciplines.has(value.slice(prefix.length)));
}

function verifyCover(fields, cover) {
  if (typeof cover !== 'string' || fields?.selection_type !== 'temporary_selection' ||
      typeof fields.titulo !== 'string' || fold(fields.titulo) !== TITLE ||
      typeof fields.opening_label !== 'string' || NOTICE.exec(fold(fields.opening_label))?.[1] !== fields.notice_id ||
      !matchesDetail(fields.detail_url, fields.notice_id) ||
      !matchesFile(fields.pdf_url, fields.notice_id, fields.source_published_on)) return null;
  const raw = cover.normalize('NFC').trim().replace(/\s+/g, ' ').slice(0, 1500);
  const page = fold(raw);
  const heading = HEADER.exec(page);
  if (!heading || heading[1] !== fields.notice_id || !page.startsWith(CLAUSE, heading[0].length)) return null;
  const start = heading[0].indexOf(heading[2]);
  const role = raw.slice(start, start + heading[2].length);
  if (fold(role) !== heading[2]) return null;
  const table = heading[0].length + CLAUSE.length;
  const row = FIRST_ROW.exec(page.slice(table));
  if (!row || !knownArea(row[1])) return { role_excerpt: role };
  const offset = table + row[0].indexOf(row[1]);
  const field = raw.slice(offset, offset + row[1].length);
  if (fold(field) !== row[1]) return null;
  return { role_excerpt: role, area_excerpt: field };
}

function confirmed(payload, cover) {
  const match = verifyCover(payload, cover);
  return match && payload.role_excerpt === match.role_excerpt && payload.area_excerpt === match.area_excerpt;
}

function roleExcerpt(payload, cover) {
  return confirmed(payload, cover) ? { label: 'Função', value: payload.role_excerpt, page: 1 } : null;
}

function areaExcerpt(payload, cover) {
  return confirmed(payload, cover) && payload.area_excerpt
    ? { label: 'Coordenação e setor de estudo (primeira linha)', value: payload.area_excerpt, page: 1 } : null;
}

async function discover(html, report) {
  // Scope is the latest page of this specific category, never its full archive.
  const section = one(find(parse(await html(UFC_INDEX)), 'section'));
  const current = one(find(section, 'span', n => n.attrs.class === 'current'));
  requireMatch(fold(text(current)) === CATEGORY);
  const cards = find(section, 'div', n => n.attrs.class === 'card');
  const eligible = cards.map(visitor).filter(Boolean);
  requireMatch(eligible.length && new Set(eligible.map(c => c.id)).size === eligible.length);
  const links = [];
  for (const item of eligible) links.push(detail(await html(item.url), item));
  report({ listed_cards: cards.length, supported_cards: links.length, index_first_page_only: true });
  return links;
}

module.exports = { discover, roleExcerpt, areaExcerpt };
