'use strict';
const olimpia = require('./olimpia');
const iguape = require('./iguape');

const { FEDERAL_INDEX, UFOPA_INDEX } = require('./official/urls');
const { documentCollector } = require('./official/collect');
const receita = require('./official/receita');
const ufopa = require('./official/ufopa');
const { UFSM_INDEX } = require('./official/ufsm-urls');
const { UFC_INDEX } = require('./official/ufc-urls');
const ufsm = require('./official/ufsm');
const ufc = require('./official/ufc');
const { INDEX: JAGUARIAIVA_INDEX } = require('./official/jaguariaiva-urls');
const jaguariaiva = require('./official/jaguariaiva');

const sources = new Map([
  [olimpia.SOURCE, Object.freeze({
    source: olimpia.SOURCE,
    territory: Object.freeze({ municipality: 'Olímpia', uf: 'SP' }),
    endpoint: olimpia.ENDPOINT,
    lockId: 1,
    fetch: olimpia.fetchSnapshot
  })],
  [iguape.SOURCE, Object.freeze({
    source: iguape.SOURCE,
    territory: Object.freeze({ municipality: 'Iguape', uf: 'SP' }),
    endpoint: iguape.BASE,
    queryUrlForYear: year => iguape.BASE + year,
    lockId: 2,
    fetch: iguape.fetchSnapshot
  })],
  ['receita-federal-2026', Object.freeze({
    source: 'receita-federal-2026',
    territory: Object.freeze({ scope: 'federal', uf: null, municipality: null }),
    endpoint: FEDERAL_INDEX,
    lockId: 3,
    documentSource: true,
    fetch: documentCollector(FEDERAL_INDEX, receita.discover)
  })],
  ['ufopa-pa', Object.freeze({
    source: 'ufopa-pa',
    territory: Object.freeze({ scope: 'institution', uf: 'PA', municipality: null }),
    endpoint: UFOPA_INDEX,
    lockId: 4,
    documentSource: true,
    fetch: documentCollector(UFOPA_INDEX, ufopa.discover)
  })],
  ['ufsm-rs', Object.freeze({
    source: 'ufsm-rs',
    territory: Object.freeze({ scope: 'institution', uf: 'RS', municipality: null }),
    endpoint: UFSM_INDEX,
    lockId: 5,
    documentSource: true,
    fetch: documentCollector(UFSM_INDEX, ufsm.discover)
  })],
  ['ufc-ce', Object.freeze({
    source: 'ufc-ce',
    territory: Object.freeze({ scope: 'institution', uf: 'CE', municipality: null }),
    endpoint: UFC_INDEX,
    lockId: 6,
    documentSource: true,
    fetch: documentCollector(UFC_INDEX, ufc.discover)
  })],
  ['jaguariaiva-pr', Object.freeze({
    source: 'jaguariaiva-pr',
    territory: Object.freeze({ municipality: 'Jaguariaíva', uf: 'PR' }),
    endpoint: JAGUARIAIVA_INDEX,
    lockId: 7,
    documentSource: true,
    fetch: documentCollector(JAGUARIAIVA_INDEX, jaguariaiva.discover)
  })]
]);

function selectSource(name = olimpia.SOURCE) {
  const source = sources.get(name);
  if (!source) throw new Error('DISCOVERY_CONFIG');
  return source;
}

module.exports = { selectSource, sourceNames: Object.freeze([...sources.keys()]) };

