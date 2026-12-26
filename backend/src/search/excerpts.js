'use strict';

const { fold } = require('../discovery/official/html');
const { issueDay } = require('../discovery/official/dates');

const { roleExcerpt } = require('../discovery/official/ufopa');
const { registration } = require('../discovery/official/ufopa-calendar');
const ufsm = require('../discovery/official/ufsm-excerpts');
const ufc = require('../discovery/official/ufc');
const { ufcDetails } = require('../discovery/official/ufc-details');
const jaguariaiva = require('../discovery/official/jaguariaiva');

const FEDERAL = 'receita-federal-2026';
const UFOPA = 'ufopa-pa';
const federalHeader = /\bsecretaria-adjunta subsecretaria de gestao corporativa edital nº (\d{1,5}), de (\d{1,2} de [a-z]+ de 2026) concurso publico para provimento de vagas nos quadros da carreira tributaria e aduaneira da receita federal do brasil edital nº (\d{1,5}\/2026 rfb) /g;
const vacancies = /torna publica a realizacao de concurso publico para provimento de ([1-9]\d{0,4}) vagas da carreira tributaria e aduaneira da receita federal do brasil, sendo (([1-9]\d{0,4}) vagas de auditor-fiscal da receita federal do brasil \(afrfb\) e ([1-9]\d{0,4}) vagas de analista-tributario da receita federal do brasil \(atrfb\))/;
const conflict = /\bnao\b|edital|retifica|convoca|prorroga|resultado|cancel|suspen|minuta|demonstracao/;

function federalRole(page, payload) {
  // A DOU page can start with an unrelated act. Never scan for a job or a
  // vacancy count outside the matching agency's own opening clause.
  const headings = [...page.matchAll(federalHeader)];
  if (headings.length !== 1 || payload.selection_type !== 'public_competition') return;
  const [header] = headings;
  if (Number(header[1]) < 1 || header[3] !== fold(payload.notice_id) || !header[3].startsWith(header[1] + '/') ||
      issueDay(header[2]) !== payload.issued_on) return;
  const start = header.index + header[0].length;
  const match = vacancies.exec(page.slice(start, start + 1300));
  if (!match || conflict.test(page.slice(start, start + match.index)) ||
      +match[1] !== payload.vacancies || +match[3] !== payload.auditor_vacancies ||
      +match[4] !== payload.analyst_vacancies || +match[3] + +match[4] !== +match[1]) return;
  const end = start + match.index + match[0].length;
  return { label: 'Cargos e vagas', start: end - match[2].length, value: match[2] };
}

const subjects = new Set(['lingua portuguesa', 'portugues', 'lingua inglesa', 'ingles', 'matematica',
  'raciocinio logico', 'informatica', 'direito administrativo', 'direito constitucional', 'direito tributario',
  'legislacao tributaria', 'legislacao aduaneira', 'contabilidade geral', 'auditoria', 'estatistica', 'economia']);

function validExam(value, issued) {
  if (!/^\d{2}\/\d{2}\/20\d{2}$/.test(value)) return false;
  const date = value.split('/').reverse().join('-');
  return date >= issued && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
}

function field(line, source, payload) {
  const { selection_type, issued_on } = payload;
  const date = /^data da prova objetiva: (.+)$/.exec(line);
  if (date && validExam(date[1], issued_on)) return 'Prova objetiva';
  const list = /^disciplinas da prova objetiva: (.+)$/.exec(line);
  if (list && list[1].split(/[,;] /).every(subject => subjects.has(subject))) return 'Matérias';
  const salary = /^remuneracao inicial(?: de (auditor-fiscal|analista-tributario))?: r\$ [1-9]\d{0,2}(?:\.\d{3})?,\d{2}(?: mensais)?$/.exec(line);
  if (!salary) return;
  // Never assign an unlabeled amount to either of two different roles.
  if (source === FEDERAL && salary[1]) return salary[1] === 'auditor-fiscal'
    ? 'Remuneração de auditor-fiscal' : 'Remuneração de analista-tributário';
  if (source === UFOPA && selection_type === 'public_competition' && !payload.role_excerpt && !salary[1]) return 'Remuneração inicial';
}

// Optional fields must form a contiguous, explicitly labeled block under
// a repeated notice identifier. Never return free-form sentences from a PDF.
function details(source, payload, pages) {
  const unique = new Map();
  const heading = 'edital nº ' + fold(payload.notice_id);
  for (const { page_number, text_content } of pages.slice(1)) {
    const lines = text_content.trim().split(/\r\n?|\n/);
    if (fold(lines[0]) !== heading) continue;
    for (const row of lines.slice(1)) {
      const value = row.trim().replace(/\s+/g, ' ');
      if (!value) continue;
      if (value.length > 200 || !/^[a-záàâãéêíóôõúüç\d ,:;$./-]+$/i.test(value)) break;
      const label = field(fold(value), source, payload);
      if (!label) break;
      if (!unique.has(label)) unique.set(label, { label, value, page: page_number });
      else if (unique.get(label)?.value !== value) unique.set(label, null);
    }
  }
  return [...unique.values()].filter(Boolean);
}

function excerpts(source, payload, pages) {
  if (![FEDERAL, UFOPA, 'ufsm-rs', 'ufc-ce', 'jaguariaiva-pr'].includes(source) || !payload?.notice_id || !Array.isArray(pages) ||
      pages[0]?.page_number !== 1 || pages.length > 500 ||
      !pages.every((p, i) => p?.page_number === i + 1 && typeof p.text_content === 'string' && p.text_content.length <= 200000)) return [];
  if (pages.reduce((size, p) => size + p.text_content.length, 0) > 5000000) return [];
  const cover = pages[0].text_content.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (source === 'ufsm-rs') return ufsm.citations(payload, pages);
  if (source === 'jaguariaiva-pr') return jaguariaiva.citations(payload, pages);
  if (source === 'ufc-ce') {
    const role = ufc.roleExcerpt(payload, cover);
    return role ? [role, ufc.areaExcerpt(payload, cover), ...ufcDetails(payload, pages)].filter(Boolean) : [];
  }
  let citation;
  if (source === FEDERAL) {
    let role;
    try { role = federalRole(fold(cover), payload); }
    catch { return []; }
    if (!role) return [];
    const value = cover.slice(role.start, role.start + role.value.length);
    if (!/^[a-záàâãéêíóôõúüç\d ()-]+$/i.test(value) || fold(value) !== role.value) return [];
    citation = { label: role.label, value, page: 1 };
  } else {
    citation = roleExcerpt(payload, cover);
  }
  if (!citation) return [];
  const result = [citation];
  if (!payload.later_publication_at) {
    result.push(...details(source, payload, pages));
    if (source === UFOPA) {
      const calendar = registration(payload, pages);
      if (calendar) result.push(calendar);
    }
  }
  return result;
}

module.exports = { excerpts };
