'use strict';

const ufCodes = [
  'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
  'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO','BR'
];
const metadataKeys = ['board', 'uf', 'registrationStart', 'registrationEnd'];

// Format dates in PostgreSQL to avoid local timezone conversion by the pg driver.
const metadataColumns = `o.board, o.uf,
  to_char(o.registration_start, 'YYYY-MM-DD') AS "registrationStart",
  to_char(o.registration_end, 'YYYY-MM-DD') AS "registrationEnd"`;

// Keep a deterministic property order and omit missing keys from historical digests.
function presentMetadata(item) {
  return Object.fromEntries(metadataKeys.filter(key => item[key] != null).map(key => [key, item[key]]));
}

module.exports = { ufCodes, metadataKeys, metadataColumns, presentMetadata };
