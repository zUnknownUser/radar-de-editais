'use strict';
const { FEDERAL_INDEX, ANNOUNCEMENT, VIEW, DOWNLOAD } = require('./urls');
const { parse, find, one, text, fold, requireMatch } = require('./html');
const { publicationDay, issueDay } = require('./dates');

const TITLE = 'comunicado: receita federal publica edital de concurso para a carreira tributaria e aduaneira';
const ANNOUNCED = /edital de abertura do concurso publico para provimento de ([1-9]\d{0,4}) vagas da carreira tributaria e aduaneira ?, sendo ([1-9]\d{0,4}) para auditor-fiscal e ([1-9]\d{0,4}) para analista-tributario\b/;
const HEADING = /\bsecretaria-adjunta subsecretaria de gestao corporativa edital nº (\d{1,5}), de (\d{1,2} de [a-z]+ de 2026) concurso publico para provimento de vagas nos quadros da carreira tributaria e aduaneira da receita federal do brasil edital nº (\d{1,5})\/2026 rfb /g;
const OPENING = /torna publica a realizacao de concurso publico para provimento de ([1-9]\d{0,4}) vagas da carreira tributaria e aduaneira da receita federal do brasil, sendo ([1-9]\d{0,4}) vagas de auditor-fiscal da receita federal do brasil \(afrfb\) e ([1-9]\d{0,4}) vagas de analista-tributario da receita federal do brasil \(atrfb\)/;

function announcement(html) {
  const headings = find(parse(html), 'h2');
  const byTitle = title => one(headings.filter(node => fold(text(node)) === title));
  byTitle('concurso publico para a receita federal 2026');
  const section = byTitle('comunicados');
  const heading = byTitle(TITLE);
  requireMatch(headings.indexOf(section) < headings.indexOf(heading) && heading.parent.closed);
  const link = one(find(heading, 'a'));
  const url = link.attrs.href;
  requireMatch(ANNOUNCEMENT.test(url) && fold(text(link)) === TITLE);
  const day = publicationDay(one(find(heading.parent, 'time')));
  requireMatch(day.startsWith('2026-'));
  return { url, day, titulo: text(link) };
}

function article(html, { url, day }) {
  const page = parse(html);
  requireMatch(fold(text(one(find(page, 'h1')))) === TITLE);
  const published = one(find(page, 'span', n => n.attrs.class === 'documentPublished'));
  const date = text(one(find(published, 'span', n => n.attrs.class === 'value')));
  requireMatch(date.split(' ')[0] === day.split('-').reverse().join('/'));
  const body = one(find(page, 'div', n => n.attrs.property === 'rnews:articleBody'));
  const paragraph = find(body, 'p')[0];
  requireMatch(paragraph?.closed);
  const first = fold(text(paragraph));
  const vacancies = ANNOUNCED.exec(first);
  requireMatch(vacancies && !/\bnao\b|retifica|convoca|prorroga|resultado|cancel|suspen|demonstracao|minuta/.test(first) &&
    Number(vacancies[1]) === Number(vacancies[2]) + Number(vacancies[3]));
  const link = one(find(body, 'a', a => fold(text(a)) === 'acesse aqui o edital'));
  requireMatch(link.attrs.href === url + VIEW);
  return { view: link.attrs.href, counts: vacancies.slice(1) };
}

function download(html, url) {
  const body = one(find(parse(html), 'div', n => n.attrs.id === 'content-core'));
  const link = one(find(body, 'a'));
  requireMatch(fold(text(link)) === 'edital.pdf' && link.attrs.href === url + DOWNLOAD);
  return link.attrs.href;
}

// Page 1 is a DOU page shared with other acts. Match a single continuous heading,
// then the opening clause and the two job counts within that act only.
function checkCover(cover, counts, day) {
  const page = fold(cover);
  const headings = [...page.matchAll(HEADING)];
  requireMatch(headings.length === 1);
  const [heading] = headings;
  requireMatch(heading[1] === heading[3] && issueDay(heading[2]) <= day && Number(heading[1]) > 0);
  const start = heading.index + heading[0].length;
  const intro = page.slice(start, start + 1300);
  const match = OPENING.exec(intro);
  requireMatch(match && !/\bnao\b|edital|retifica|convoca|prorroga|resultado|cancel|suspen|minuta|demonstracao/.test(intro.slice(0, match.index)) &&
    counts.every((count, i) => count === match[i + 1]));
  return {
    notice_id: heading[3] + '/2026 RFB', issued_on: issueDay(heading[2]), auditor_vacancies: Number(counts[1]),
    analyst_vacancies: Number(counts[2]), vacancies: Number(counts[0])
  };
}

async function discover(html) {
  const index = announcement(await html(FEDERAL_INDEX));
  const { view, counts } = article(await html(index.url), index);
  const pdf_url = download(await html(view), index.url);
  return [{
    fields: {
      titulo: index.titulo,
      selection_type: 'public_competition', source_published_on: index.day,
      announcement_url: index.url, viewer_url: view, pdf_url
    },
    verify: cover => checkCover(cover, counts, index.day)
  }];
}

module.exports = { discover };
