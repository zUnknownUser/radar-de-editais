'use strict';
const { UFOPA_INDEX, allowedResource } = require('./urls');
const { parse, find, one, text, fold, requireMatch } = require('./html');
const { publicationDay, issueDay } = require('./dates');
const { cardRole, openingRole } = require('./ufopa-roles');

const ROLE_TEXT = /^[a-záàâãéêíóôõúüç ,-]+$/i;
// Keep the original snapshot identity for the two previously supported titles.
const COMPETITION = 'concurso publico para professor efetivo';
const TEMPORARY = 'processo seletivo simplificado para professor substituto e profissional tecnico especializado em lingua de sinais';
const HEADER = /^universidade federal do oeste do para (?:comissao organizadora de concurso centro de selecoes e concursos - cescon|pro-reitoria de gestao de pessoas coordenacao de admissao de pessoal) edital nº (\d{1,5}\/20\d\d), de (\d{1,2} de [a-z]+ de 20\d\d) /;

function noticeId(value) {
  const [number, year] = value.split('/');
  requireMatch(Number(number) > 0);
  return Number(number) + '/' + year;
}

function checkCover(cover, id, card, labelDay, published) {
  const raw = cover.normalize('NFC').replace(/\s+/g, ' ').trim();
  const page = fold(raw).slice(0, 1600);
  const header = HEADER.exec(page);
  requireMatch(header && noticeId(header[1]) === id && id.endsWith('/' + header[2].slice(-4)));
  const issued_on = issueDay(header[2]);
  requireMatch(issued_on <= published && (!labelDay || issued_on === labelDay));
  const role = openingRole(page.slice(header[0].length), card);
  requireMatch(role);
  const start = header[0].length + role.offset;
  const value = raw.slice(start, start + role.value.length);
  requireMatch(ROLE_TEXT.test(value) && fold(value) === role.value);
  return { notice_id: id, issued_on, role_excerpt: value };
}

function roleExcerpt(payload, cover) {
  if (typeof payload?.titulo !== 'string' || typeof cover !== 'string') return null;
  const card = cardRole(fold(payload.titulo));
  if (!card || card.type !== payload.selection_type) return null;
  try {
    const checked = checkCover(cover, payload.notice_id, card, payload.issued_on, payload.source_published_on);
    if (payload.issued_on !== checked.issued_on ||
        (payload.role_excerpt !== undefined && checked.role_excerpt !== payload.role_excerpt)) return null;
    const label = card.type === 'public_competition' ? 'Cargo' : 'Funções temporárias';
    return { label, value: checked.role_excerpt, page: 1 };
  } catch { return null; }
}

function publication(card, label, optional = false) {
  const labels = find(card, 'p', node => fold(text(node)) === label);
  if (optional && !labels.length) return null;
  const group = one(labels).parent;
  requireMatch(group.name === 'div' && group.closed);
  const anchor = one(find(group, 'a'));
  const time = one(find(group, 'time'));
  const timestamp = time.attrs.datetime;
  const day = publicationDay(time);
  return { group, anchor, timestamp, day };
}

function candidate(card) {
  const heading = one(find(card, 'h3'));
  requireMatch(card.closed && /^titulo-edital-[1-9]\d*$/.test(heading.attrs.id) &&
    heading.attrs.id === card.attrs['aria-labelledby']);
  const titulo = text(one(find(heading, 'a')));
  requireMatch(text(heading) === titulo);
  if (titulo.length > 220 || !ROLE_TEXT.test(titulo.normalize('NFC'))) return null;
  const title = fold(titulo);
  const role = cardRole(title);
  if (!role) return null;
  const selection_type = role.type;
  const badge = one(find(card, 'span', n => /^edital nº \d{1,5}\/20\d\d$/.test(fold(text(n)))));
  const id = noticeId(text(badge).split(' ').at(-1));
  const opening = publication(card, 'edital de abertura');
  one(find(opening.group, 'span', n => text(n) === 'PDF'));
  const label = text(opening.anchor).replace(/ \(abre em nova aba\)$/, '');
  requireMatch(label.length <= 300);
  const match = /^edital (?:nº )?(\d{1,5}\/20\d\d)(?:, de (\d{1,2} de [a-z]+ de 20\d\d)| - (.+))$/.exec(fold(label));
  requireMatch(match && noticeId(match[1]) === id && (match[2] ? match[2].endsWith(id.slice(-4)) : match[3] === title));
  const labelDay = match[2] ? issueDay(match[2]) : null;
  requireMatch(!labelDay || labelDay <= opening.day);
  const href = opening.anchor.attrs.href;
  requireMatch(href?.startsWith('/concursos/publicacoes/'));
  const pdf_url = new URL(UFOPA_INDEX).origin + href;
  requireMatch(allowedResource(pdf_url, 'pdf'));
  const latest = publication(card, 'publicacao mais recente', true);
  // Do not follow newer acts, or persist titles that may contain names.
  const different = latest && (latest.anchor.attrs.href !== href || latest.timestamp !== opening.timestamp);
  if (latest) requireMatch(Date.parse(latest.timestamp) >= Date.parse(opening.timestamp));
  return {
    fields: { titulo, selection_type, pdf_url, opening_label: label, source_published_on: opening.day,
      later_publication_at: different ? latest.timestamp : null },
    verify(cover) {
      const checked = checkCover(cover, id, role, labelDay, opening.day);
      if (title === COMPETITION || title === TEMPORARY) {
        return { notice_id: checked.notice_id, issued_on: checked.issued_on };
      }
      return checked;
    }
  };
}

async function discover(html, report) {
  const page = parse(await html(UFOPA_INDEX));
  requireMatch(!find(page, 'base').length && !find(page, 'a', n =>
    n.attrs.rel === 'next' || /[?&](?:page|pagina)=/.test(n.attrs.href)).length);
  const heading = one(find(page, 'h2', n => n.attrs.id === 'lista-editais'));
  const count = /^(\d+) (?:edital|editais)$/.exec(fold(text(one(find(heading.parent, 'p')))));
  const cards = find(page, 'article');
  requireMatch(count && Number(count[1]) === cards.length && cards.length > 0);
  const rows = cards.map(candidate).filter(Boolean);
  requireMatch(rows.length && new Set(rows.map(r => r.fields.pdf_url)).size === rows.length);
  report({ listed_cards: cards.length, supported_cards: rows.length });
  return rows.sort(({ fields: a }, { fields: b }) =>
    a.selection_type.localeCompare(b.selection_type) || b.source_published_on.localeCompare(a.source_published_on));
}

module.exports = { discover, roleExcerpt };
