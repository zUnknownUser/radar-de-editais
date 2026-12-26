'use strict';
const { uuid, page, pageResult } = require('./schemas');
const { ufCodes } = require('../catalog-metadata');

// Fastify coerces a single query value to a one-element array. Repeating keys
// preserves punctuation (including commas) in the editorial labels.
const label = { type: 'string', maxLength: 200, pattern: '\\S', not: { pattern: '\\u0000' } };
const repeated = (items, maxItems) => ({ type: 'array', minItems: 1, maxItems, items });
const criteria = {
  id: repeated(uuid, 100),
  q: { type: 'string', maxLength: 100, pattern: '^[^\\u0000]*$', default: '' },
  board: repeated(label, 5),
  uf: repeated({ type: 'string', enum: ufCodes }, 28),
  area: repeated(label, 5),
  registrationStatus: { type: 'string', enum: ['open', 'upcoming', 'closed', 'unknown'] },
  deadlineDays: { type: 'string', enum: ['0', '7', '15', '30'] }
};
const searchQuery = { ...page, properties: {
  ...page.properties, ...criteria, order: { type: 'string', enum: ['updated', 'upcoming'] }
} };
const countQuery = { type: 'object', additionalProperties: false, properties: criteria };
const emptyQuery = { type: 'object', additionalProperties: false, properties: {} };

function filtersFrom(query) {
  const { q, limit, offset, ...filters } = query;
  for (const key of ['board', 'area']) {
    if (filters[key]) filters[key] = filters[key].map(value => value.trim());
  }
  if (filters.deadlineDays !== undefined) filters.deadlineDays = Number(filters.deadlineDays);
  return filters;
}

function registerCatalogRoutes(app, { repo, auth }) {
  if (typeof auth !== 'function') throw new Error('CATALOG_AUTH_REQUIRED');
  app.get('/v1/opportunities', { onRequest: auth, schema: { querystring: searchQuery } }, async req => {
    const { q, limit, offset } = req.query;
    const items = await repo.list(q.trim(), limit + 1, offset, filtersFrom(req.query));
    return pageResult(items, limit, offset);
  });
  app.get('/v1/opportunities/filters', { onRequest: auth, schema: { querystring: emptyQuery } },
    async () => repo.filters());
  app.get('/v1/opportunities/count', { onRequest: auth, schema: { querystring: countQuery } }, async req => {
    const count = await repo.count(req.query.q.trim(), filtersFrom(req.query));
    return { count };
  });
  const params = { type: 'object', additionalProperties: false, required: ['id'], properties: { id: uuid } };
  app.get('/v1/opportunities/:id', { onRequest: auth, schema: { params } }, async (req, reply) => {
    const item = await repo.detail(req.params.id);
    return item || reply.code(404).send({ error: 'not_found' });
  });
}
module.exports = { registerCatalogRoutes };
