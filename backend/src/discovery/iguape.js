'use strict';
const { setTimeout: sleep } = require('node:timers/promises');
const { fetchBody } = require('./fetch-body');
const { collectRecords } = require('./municipal-records');
const SOURCE = 'iguape-sp';
const { IGUAPE_BASE: BASE } = require('./endpoints');

function parseSnapshot(body) {
  let value;
  try { value = JSON.parse(body); } catch (_) { throw new Error('DISCOVERY_RESPONSE'); }
  if (!value || Array.isArray(value) || typeof value !== 'object' || !Array.isArray(value.dados)) throw new Error('DISCOVERY_RESPONSE');
  const rows = value.dados;
  if (rows.length === 1 && Array.isArray(rows[0]) && rows[0].length === 1 && rows[0][0] === 'Nenhum registro encontrado.') return [];
  return collectRecords(rows);
}

async function fetchSnapshot({ now = new Date(), signal, get, delay = sleep, onQuery } = {}) {
  const year = now instanceof Date ? now.getUTCFullYear() : NaN;
  if (!Number.isInteger(year) || year < 1901 || year > 2099) throw new Error('DISCOVERY_CONFIG');
  const unique = new Map();
  for (const [index, y] of [year - 1, year, year + 1].entries()) {
    signal?.throwIfAborted();
    if (index) await delay(10000, undefined, { signal });
    signal?.throwIfAborted();
    const body = await (get ? get(BASE + y) : fetchBody(BASE + y, undefined, undefined, signal));
    const rows = parseSnapshot(body);
    onQuery?.(body, rows.length, y);
    for (const row of rows) {
      const previous = unique.get(row.fingerprint);
      if (previous) previous.queryYears.push(y);
      else unique.set(row.fingerprint, { ...row, queryYears: [y] });
    }
  }
  return [...unique.values()];
}

module.exports = { SOURCE, BASE, parseSnapshot, fetchSnapshot };

