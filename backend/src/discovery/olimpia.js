'use strict';
const { fetchBody } = require('./fetch-body');
const { collectRecords } = require('./municipal-records');
const SOURCE = 'olimpia-sp';
const { OLIMPIA_ENDPOINT: ENDPOINT } = require('./endpoints');
function parseSnapshot(body) {
  let rows;
  try { rows = JSON.parse(body); } catch (_) { throw new Error('DISCOVERY_RESPONSE'); }
  return collectRecords(rows);
}
async function fetchSnapshot({ get, signal, onQuery } = {}) {
  signal?.throwIfAborted();
  const body = await (get ? get(ENDPOINT) : fetchBody(ENDPOINT, undefined, undefined, signal));
  const rows = parseSnapshot(body);
  onQuery?.(body, rows.length);
  return rows;
}
module.exports = { SOURCE, ENDPOINT, parseSnapshot, fetchSnapshot };

