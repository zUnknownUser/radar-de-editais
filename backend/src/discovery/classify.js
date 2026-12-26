'use strict';

// Textual hints for human triage only. Never part of the snapshot or its identity.
function normalize(value) {
  if (typeof value !== 'string') return '';
  return value.toLowerCase()
    .replace(/&#(x[0-9a-f]{1,6}|[0-9]{1,7});/g, (_, number) => {
      const point = number.startsWith('x') ? parseInt(number.slice(1), 16) : Number(number);
      return point <= 0x10ffff ? String.fromCodePoint(point).toLowerCase() : ' ';
    })
    .replace(/&([aeiou])(?:acute|grave|tilde|circ|uml);/g, '$1')
    .replace(/&ccedil;/g, 'c')
    .replace(/&(?:nbsp|ordm|ordf|deg);|<[^<>]{1,256}>/g, ' ')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

const ABSENCE = /\b(?:nao (?:ha|houve|havera|existem?|possui|realizou|realizara|foi realizado|foram realizados)|^sem|ausencia de|inexistencia de) (?:nenhum |novos? |realizacao de |abertura de |registros? de )?(?:concursos?|processos? seletivos?)\b/;
const SAMPLE = /\b(?:^minuta$|documento de demonstracao|minuta (?:de |do )?edital|modelo de edital|edital de exemplo|concurso (?:publico )?(?:simulado|ficticio)|versao de teste)\b/;
const OTHER_SCOPE = /\bconcurso (?:publico )?(?:cultural|estudantil|literario|artistico|fotografico|de (?:redacao|fotografia|poesia|projetos|beleza))\b/;
const FOLLOW_UP = /\b(?:(?:convoca|prorroga|retifica|homologa|revoga|anula|altera)(?:cao|coes|d[oa]s?)?|suspende|suspensao|cancela|cancelamento|adia|adiamento|reabre|reabertura|republicacao|erratas?|resultados?|gabaritos?|classificacao|nomeacao|comunicado)\b/;
const NOTICE_PREFIX = /^(?:(?:edital|aviso)(?: n(?:o|umero)?)?(?: \d+){0,2} (?:de )?)?$/;
const CLOSED = /\b(?:concluid|encerrad|homologad|finalizad|cancelad|suspens|anulad|revogad|expirad|inativ|arquivad)[oa]s?\b/;
const COMPETITION = /\bconcurso publico\b/;
const SELECTION = /\bprocesso seletivo (?:publico|simplificado)\b/;
const OPENING = /\b(?:edital (?:de |da )?abertura|abertura (?:de |d[oa]s? )?(?:inscricoes|concurso publico|processo seletivo))\b/;

function classifyCandidate({ titulo, situacao, descricao } = {}) {
  const title = normalize(titulo);
  const description = normalize(descricao);
  const signals = [];
  const mark = (field, code) => signals.push({ field, code });
  const result = kind => ({ version: 1, kind, signals });

  for (const [field, text] of [['titulo', title], ['descricao', description]]) {
    if (ABSENCE.test(text)) mark(field, 'absence');
    if (SAMPLE.test(text)) mark(field, 'sample');
  }
  if (signals.length) return result('negative');
  if (OTHER_SCOPE.test(title)) mark('titulo', 'other_scope');
  if (OTHER_SCOPE.test(description)) mark('descricao', 'other_scope');
  if (signals.length) return result('other');
  if (FOLLOW_UP.test(title)) mark('titulo', 'follow_up');
  const act = FOLLOW_UP.exec(description);
  if (act && NOTICE_PREFIX.test(description.slice(0, act.index))) mark('descricao', 'follow_up');
  if (signals.length) return result('follow_up');

  // Only the title can suggest an opening. A description may quote other
  // notices, and the source's status never establishes open registration.
  if (COMPETITION.test(title)) mark('titulo', 'public_competition');
  if (SELECTION.test(title)) mark('titulo', 'selection');
  const inScope = signals.length > 0;
  const opening = OPENING.test(title);
  if (opening) mark('titulo', 'opening');
  const conflict = CLOSED.test(title) || /\b(?:nao|sem)\b/.test(title);
  const status = normalize(situacao);
  if (conflict) mark('titulo', 'title_conflict');
  if (CLOSED.test(status)) mark('situacao', 'closed_status');
  else if (FOLLOW_UP.test(status)) mark('situacao', 'follow_up_status');
  else if (inScope && opening && !conflict) return result('opening_hint');
  return result('uncertain');
}

module.exports = { classifyCandidate };
