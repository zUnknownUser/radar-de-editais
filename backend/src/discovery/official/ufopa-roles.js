'use strict';

// Recognize occupations and qualifications, never arbitrary text following
// "para". A new combination needs the same role in the card and in the act.
const jobs = new Set([
  'professor', 'professor efetivo', 'professor substituto', 'professor visitante',
  'professor da carreira do magisterio superior', 'professor do magisterio superior',
  'professor de magisterio superior', 'professor do ensino basico tecnico e tecnologico',
  'professor de ensino basico tecnico e tecnologico', 'professor de libras',
  'profissional tecnico especializado em lingua de sinais', 'tradutor e interprete de libras',
  'tradutor e interprete de linguagem de sinais', 'tecnico-administrativo em educacao',
  'tecnicos-administrativos em educacao', 'tecnico administrativo em educacao',
  'tecnicos administrativos em educacao', 'tecnico em assuntos educacionais',
  'administrador', 'arquiteto e urbanista',
  'arquivista', 'assistente social', 'auditor', 'bibliotecario', 'bibliotecario-documentalista',
  'biologo', 'contador', 'economista', 'enfermeiro', 'engenheiro', 'engenheiro agronomo',
  'engenheiro civil', 'engenheiro eletricista', 'estatistico', 'farmaceutico', 'fisioterapeuta',
  'fonoaudiologo', 'jornalista', 'medico', 'medico veterinario', 'nutricionista', 'odontologo',
  'pedagogo', 'psicologo', 'quimico', 'secretario executivo', 'sociologo', 'tecnico de laboratorio'
]);
const specialties = new Set([
  'administracao', 'agronegocio', 'agropecuaria', 'alimentos', 'analise de sistemas', 'artes',
  'audiovisual', 'biologia', 'bioquimica', 'biblioteconomia', 'ciencia da computacao',
  'ciencias biologicas', 'ciencias contabeis', 'ciencias sociais', 'comunicacao social', 'contabilidade',
  'direito', 'economia', 'educacao', 'educacao fisica', 'eletrica', 'eletrotecnica', 'enfermagem',
  'engenharia civil', 'engenharia eletrica', 'engenharia florestal', 'estatistica', 'farmacia',
  'filosofia', 'fisica', 'geografia', 'geologia', 'gestao de pessoas', 'historia', 'informatica',
  'laboratorio', 'letras', 'libras', 'lingua portuguesa', 'lingua inglesa', 'matematica',
  'mecanica', 'medicina', 'meio ambiente', 'musica', 'nutricao', 'odontologia', 'pedagogia',
  'psicologia', 'quimica', 'redes de computadores', 'seguranca do trabalho', 'servico social',
  'sistemas de informacao', 'sociologia', 'tecnologia da informacao'
]);

function occupation(value) {
  if (jobs.has(value)) return true;
  const match = /^(?:professor(?: efetivo| substituto| visitante)?|tecnico|tecnico de laboratorio|analista|assistente|auxiliar|especialista) (?:de|em) (.+)$/.exec(value);
  return Boolean(match && specialties.has(match[1]));
}

const competition = /^concurso publico(?: de provas(?: e titulos)?)? para (?:provimento de )?(?:cargos? (?:efetivos? )?de )?/;
const selection = /^processo seletivo simplificado para (?:contratacao temporaria de )?/;

function cardRole(title) {
  if (title.length > 220) return null;
  const effective = competition.test(title);
  const prefix = (effective ? competition : selection).exec(title);
  if (!prefix) return null;
  const role = title.slice(prefix[0].length);
  if (!occupation(role) && !role.split(/, | e /).every(occupation)) return null;
  if (effective ? /\b(?:substituto|visitante|temporario)\b/.test(role) : /\befetivo\b/.test(role)) return null;
  return { type: effective ? 'public_competition' : 'temporary_selection', role };
}

const higherEducation = 'professor da carreira do magisterio superior';
const temporaryTitle = /^processo seletivo simplificado para contratacao temporaria de /;
const publicOpening = /^torna publica a abertura de concurso publico(?: de provas(?: e titulos)?)? (?:destinado ao|para) provimento de (?:cargos? (?:efetivos? )?de )?/;
const temporaryOpening = /^torna publica a abertura de processo seletivo simplificado (?:destinado a|para) contratacao temporaria de /;
const conflict = /\bnao\b|edital|retifica|convoca|prorroga|resultado|cancel|suspen|minuta|demonstracao|homologa|errata|revoga|anula|reabertura/;

function openingRole(intro, card) {
  const effective = card.type === 'public_competition';
  const prefix = (effective ? competition : temporaryTitle).exec(intro);
  if (!prefix) return null;
  const heading = intro.slice(prefix[0].length);
  // The portal's shorthand for a tenured professor differs from the PDF.
  const professor = effective && card.role === 'professor efetivo' && heading.startsWith(higherEducation + ' ');
  const value = professor ? higherEducation : card.role;
  if (!heading.startsWith(value)) return null;
  const tail = heading.slice(value.length);
  if (!/^(?: \d{1,2})? (?:a reitora|o reitor|[ao] pro-reitor[a]?|o orgao|a universidade|torna publica)\b/.test(tail)) return null;
  const position = tail.indexOf('torna publica');
  if (position < 0 || conflict.test(tail.slice(0, position))) return null;
  const clause = tail.slice(position);
  const opening = (effective ? publicOpening : temporaryOpening).exec(clause);
  if (!opening) return null;
  const expected = professor ? 'cargos efetivos da carreira do magisterio superior' : value;
  const post = clause.slice(opening[0].length);
  if (!post.startsWith(expected) || !/^(?:$|[.,;]| nos termos\b)/.test(post.slice(expected.length))) return null;
  return { offset: prefix[0].length, value };
}

module.exports = { cardRole, openingRole };
