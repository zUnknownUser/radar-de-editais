'use strict';
const { parse, find, one, text, fold, requireMatch } = require('./html');
const { publicationDay, validDay } = require('./dates');
const { UFSM_INDEX, NEWS, DETAIL, PDF, linked } = require('./ufsm-urls');
const { checkOpening } = require('./ufsm-excerpts');

const title = /^abertura de edital de concurso publico para docentes do magisterio superior na ufsm (?:–|&#8211;|-) (\d{1,3}) vagas?$/;
const lead = /^a universidade federal de santa maria informa que, no periodo de \d\d\/\d\d\/20\d\d a \d\d\/\d\d\/20\d\d, estarao abertas as inscricoes de concurso publico para (\d{1,3}) \([a-z ]{2,40}\) vagas? de professor da carreira de magisterio superior \(edital ufsm n\. (\d{1,5}\/20\d\d)\)\.$/;
const opening = /^edital de abertura (?:- )?publicado no diario oficial da uniao(?: de (\d\d\/\d\d\/20\d\d))? \(pdf - \d+(?:[.,]\d+)? [km]b\)$/;
const hasClass = name => node => node.attrs.class?.split(/\s+/).includes(name);
const page = html => {
  const root = parse(html);
  requireMatch(!find(root, 'base').length);
  return root;
};

function news(html, item) {
  const root = page(html);
  const heading = one(find(root, 'h1', hasClass('entry-title')));
  requireMatch(fold(text(heading)) === fold(item.titulo));
  const article = one(find(root, 'article', hasClass('category-noticias')));
  const source_published_on = publicationDay(one(find(article, 'time', hasClass('published'))));
  const body = one(find(article, 'div', hasClass('noticia-conteudo')));
  const paragraphs = find(body, 'p');
  requireMatch(paragraphs[0]?.closed);
  const statement = lead.exec(fold(text(paragraphs[0])));
  requireMatch(statement && +statement[1] === item.vacancies);
  const notice_id = statement[2];
  const ref = one(paragraphs.filter(p => fold(text(p)).includes('edital ufsm n. ' + notice_id +
    ', publicado no endereco eletronico: ')));
  // Some posts print the literal URL without an anchor. Never construct it from the notice number.
  const anchors = find(ref, 'a', node => node.attrs.href !== undefined || text(node).length);
  const detail_url = anchors.length ? one(anchors).attrs.href : text(ref).split(' ').at(-1);
  requireMatch(DETAIL.test(detail_url) && text(ref).includes(': ' + detail_url) &&
    (!anchors.length || text(anchors[0]) === detail_url) && DETAIL.exec(detail_url).slice(1).join('/') === notice_id);
  return { ...item, notice_id, source_published_on, detail_url };
}

function detail(html, item) {
  const article = one(find(page(html), 'article', hasClass('type-editais')));
  const heading = fold(text(one(find(article, 'h4'))));
  const id = /^concurso: (\d{1,5}\/20\d\d) (?:&#8211;|–|-) concurso (?:publico|docente) para professor da carreira do magisterio superior$/.exec(heading);
  requireMatch(id && id[1] === item.notice_id);
  const table = one(find(article, 'table', hasClass('arquivos')));
  const anchor = one(find(table, 'a', a => opening.test(fold(text(a)))));
  const pdf_url = anchor.attrs.href;
  const file = PDF.exec(pdf_url);
  requireMatch(file && anchor.parent.name === 'td');
  const gazette_day = validDay(file.slice(4).reverse().join('-'));
  const labelDate = opening.exec(fold(text(anchor)))[1];
  requireMatch(!labelDate || labelDate.split('/').reverse().join('-') === gazette_day);
  const fields = { ...item, pdf_url, gazette_day, selection_type: 'public_competition' };
  requireMatch(linked(fields));
  let latest = null;
  for (const row of find(table, 'tr')) {
    const cells = find(row, 'td');
    if (!cells.length) continue;
    requireMatch(cells.length === 3 && row.closed);
    const date = /^(\d\d)\/(\d\d)\/(20\d\d) ([01]\d|2[0-3]):([0-5]\d)$/.exec(text(cells[2]));
    requireMatch(date);
    const day = validDay(date.slice(1, 4).reverse().join('-'));
    if (cells[0] === anchor.parent) requireMatch(text(cells[1]) === 'Edital' && day === gazette_day);
    const stamp = day + 'T' + date[4] + ':' + date[5];
    if (day > gazette_day && (!latest || latest < stamp)) latest = stamp;
    // Never fetch lists of applicants, results, tutorials or amendments.
    if (/\b(?:anul|revoga|suspens|cancelamento|retifica|errata)/.test(fold(text(cells[0])))) return null;
  }
  // The announcement may follow the gazette. A later act on the portal is a warning.
  fields.later_publication_at = latest && latest.slice(0, 10) > item.source_published_on ? latest : null;
  return { fields, verify: cover => checkOpening(cover, fields) };
}

async function discover(html, report) {
  const root = page(await html(UFSM_INDEX));
  one(find(root, 'h1', n => fold(text(n)) === 'categoria: noticias'));
  const articles = find(root, 'article', hasClass('category-noticias'));
  requireMatch(articles.length);
  const links = [];
  const seen = new Set();
  let openings = 0;
  for (const article of articles) {
    const anchors = find(article, 'a', a => title.test(fold(text(a))));
    if (!anchors.length) continue;
    const anchor = one(anchors);
    const titulo = text(anchor).replace('&#8211;', '–');
    const announcement_url = anchor.attrs.href;
    const match = NEWS.exec(announcement_url);
    const vacancies = +title.exec(fold(titulo))[1];
    requireMatch(article.closed && match && vacancies > 0 && +match[4] === vacancies && !seen.has(announcement_url));
    seen.add(announcement_url);
    openings++;
    const item = news(await html(announcement_url), { titulo, announcement_url, vacancies });
    requireMatch(!seen.has(item.detail_url));
    seen.add(item.detail_url);
    const document = detail(await html(item.detail_url), item);
    if (document) links.push(document);
  }
  report({ listed_cards: articles.length, supported_cards: links.length, rejected_cards: openings - links.length,
    index_first_page_only: true });
  requireMatch(links.length > 0);
  return links;
}

module.exports = { discover };
