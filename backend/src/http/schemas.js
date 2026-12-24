'use strict';
const uuid = { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' };
const page = {
  type: 'object', additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
    offset: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER, default: 0 }
  }
};

// Callers fetch one extra row. A completely full final page has no continuation.
function pageResult(rows, limit, offset) {
  const next = offset + limit;
  return {
    items: rows.slice(0, limit),
    nextOffset: rows.length > limit && Number.isSafeInteger(next) ? next : null
  };
}

const kind = { type: 'string', enum: ['favorites', 'progress'] };
const params = { type: 'object', additionalProperties: false, required: ['kind', 'id'], properties: { kind, id: uuid } };
const body = {
  type: 'object', additionalProperties: false, required: ['value', 'expectedVersion'],
  properties: { value: { type: 'boolean' }, expectedVersion: { type: 'integer', minimum: 0, maximum: 2147483646 } }
};
module.exports = { uuid, page, pageResult, kind, params, body };
