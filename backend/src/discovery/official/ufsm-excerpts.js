'use strict';

const { fold } = require('./html');
const { issueDay } = require('./dates');
const { linked } = require('./ufsm-urls');

const header = /\bedital ufsm nº (\d{1,5}), de (\d{1,2} de [a-z]+ de 20\d\d) concurso publico para docentes do magisterio superior (?:a reitora|o reitor) da universidade federal de santa maria, /g;
const clause = /torna publica a abertura das inscricoes para concurso publico destinado ao provimento de cargos da carreira de magisterio superior da universidade federal de santa maria, na classe a, com a denominacao de professor assistente, nivel 1,/;
const summary = / \. \.(professor assistente do magisterio superior) \.(\d{1,3}) \./g;
const area = /\.(?:ciencias (?:da saude|agrarias|exatas e da terra|sociais aplicadas|humanas|biologicas)|linguistica, letras e artes|engenharias)\/ (?:odontologia|letras|agronomia|engenharia (?:eletrica|civil|mecanica|quimica)|comunicacao|ciencia da computacao|artes|economia|fisica|quimica|medicina|farmacia|fisioterapia|nutricao|direito|educacao|administracao|enfermagem|matematica|estatistica|psicologia|geografia|historia|filosofia)(?=\/| \(| \.)/g;

function checkOpening(cover, item) {
  const raw = cover.normalize('NFC').replace(/\s+/g, ' ').trim();
  const page = fold(raw);
  const date = /, (\d{1,2} de [a-z]+ de 20\d\d) issn 1677-7069 secao 3 /.exec(page.slice(0, 550));
  const headings = [...page.matchAll(header)];
  if (!linked(item) || item.selection_type !== 'public_competition' || !date || headings.length !== 1) return null;
  const [heading] = headings;
  let issued_on;
  try {
    if (issueDay(date[1]) !== item.gazette_day) return null;
    issued_on = issueDay(heading[2]);
  } catch { return null; }
  if (!+heading[1] || heading[1] + '/' + issued_on.slice(0, 4) !== item.notice_id || issued_on > item.gazette_day) return null;
  const start = heading.index + heading[0].length;
  const intro = page.slice(start, start + 2500);
  const opening = clause.exec(intro);
  if (!opening || /\bnao\b|edital|retifica|revoga|suspens|prorroga|convoca|cancel|resultado|demonstracao|minuta/.test(intro.slice(0, opening.index))) return null;
  const table = page.indexOf('2. quadro de vagas ', start + opening.index + opening[0].length);
  const end = page.indexOf('3. das inscricoes ', table);
  if (table < 0 || table > start + 3200 || end < table) return null;
  const block = page.slice(table, end);
  if (!block.includes('.area do concurso .regime de trabalho') || !block.includes('.total de vagas oferecidas no edital ')) return null;
  const roles = [...block.matchAll(summary)];
  if (roles.length !== 1 || +roles[0][2] !== item.vacancies) return null;
  const pos = table + roles[0].index + roles[0][0].indexOf(roles[0][1]);
  const role_excerpt = raw.slice(pos, pos + roles[0][1].length);
  if (fold(role_excerpt) !== roles[0][1]) return null;

  // Only literal, recognized discipline prefixes from the vacancy table.
  const areas = new Set();
  for (const match of block.slice(0, roles[0].index).matchAll(area)) {
    const value = raw.slice(table + match.index + 1, table + match.index + match[0].length);
    if (fold(value) === match[0].slice(1)) areas.add(value);
  }
  return { issued_on, role_excerpt, area_excerpt: [...areas].join(' | ') || null };
}

const pay = / \. \.Classe\/Nível\* \.Regime de Trabalho \.Titulação \.Vencimento Básico \(VB\)\* \.Retribuição por Titulação \(RT\)\* \.Total da remuneração VB \+ RT \. \.(Classe A, Professor Assistente, Nível 1 \.Dedicação Exclusiva \.Doutorado \.R\$ ([\d.]+,\d\d) \.R\$ ([\d.]+,\d\d) \.R\$ ([\d.]+,\d\d)) 14\. DA JORNADA DE TRABALHO/;
function cents(amount) {
  return /^[1-9]\d{0,2}(?:\.\d{3})?,\d{2}$/.test(amount) ? Number(amount.replace(/[.,]/g, '')) : NaN;
}

function remuneration(pages, day) {
  const candidates = [];
  for (const { page_number, text_content } of pages.slice(1)) {
    const text = text_content.normalize('NFC').trim().replace(/\s+/g, ' ');
    const date = /, (\d{1,2} de [a-z]+ de 20\d\d) issn 1677-7069 secao 3 /.exec(fold(text.slice(0, 550)));
    if (!date || /\b(?:EDITAL (?:UFSM )?N[º.]|RETIFICAÇÃO|EXTRATO DE\b|UNIVERSIDADE FEDERAL DE\b)/.test(text)) break;
    try { if (issueDay(date[1]) !== day) break; } catch { break; }
    const match = pay.exec(text);
    if (match && text.includes('13. DAS ATRIBUIÇÕES DOS DOCENTES E REMUNERAÇÃO') &&
        text.includes('13.2. O ingresso na Carreira de Magistério Superior') &&
        cents(match[2]) + cents(match[3]) === cents(match[4])) {
      candidates.push({ label: 'Vencimento básico, titulação e total', value: match[1], page: page_number });
    }
  }
  return candidates.length === 1 ? candidates : [];
}

function citations(payload, pages) {
  const checked = checkOpening(pages[0].text_content, payload);
  if (!checked || Object.keys(checked).some(key => checked[key] !== payload[key])) return [];
  const result = [{ label: 'Cargo', value: checked.role_excerpt, page: 1 }];
  for (const value of checked.area_excerpt?.split(' | ') ?? []) result.push({ label: 'Área do concurso', value, page: 1 });
  if (!payload.later_publication_at) result.push(...remuneration(pages, payload.gazette_day));
  return result;
}

module.exports = { checkOpening, citations };
