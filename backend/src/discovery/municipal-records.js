'use strict';
const { createHash } = require('node:crypto');

function validText(text, max) {
  return text.length <= max && !text.includes('\u0000') && text.isWellFormed();
}

function validEntry([key, value]) {
  if (!validText(key, 100)) return false;
  if (typeof value === 'string') return validText(value, 32768);
  if (typeof value === 'number') {
    return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
  }
  return value === null || typeof value === 'boolean';
}

function collectRecords(rows, { allowEmpty = false } = {}) {
  if (!Array.isArray(rows) || (!allowEmpty && rows.length === 0) || rows.length > 5000) throw new Error('DISCOVERY_RESPONSE');
  const unique = new Map();
  for (const row of rows) {
    if (!row || Array.isArray(row) || typeof row !== 'object' || typeof row.titulo !== 'string' || !row.titulo.trim())
      throw new Error('DISCOVERY_RESPONSE');
    const entries = Object.entries(row);
    if (entries.length > 100 || !entries.every(validEntry)) throw new Error('DISCOVERY_RESPONSE');
    const payload = Object.fromEntries(entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    unique.set(fingerprint, { fingerprint, payload });
  }
  return [...unique.values()];
}

module.exports = { collectRecords };
