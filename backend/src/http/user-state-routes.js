'use strict';
const { page, pageResult, kind, params, body } = require('./schemas');

// Fastify's query coercion is useful for URL parameters, but a JSON null,
// numeric flag or one-element array must never turn into a state change.
async function validateStateTypes(req, reply) {
  if (typeof req.body?.value !== 'boolean' || !Number.isInteger(req.body.expectedVersion)) {
    return reply.code(400).send({ error: 'invalid_request' });
  }
}

function registerUserStateRoutes(app, { repo, auth }) {
  const readParams = { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind } };
  app.get('/v1/me/:kind', { onRequest: auth, schema: { params: readParams, querystring: page } }, async req => {
    const { limit, offset } = req.query;
    const rows = await repo.state(req.params.kind, req.uid, limit + 1, offset);
    return pageResult(rows, limit, offset);
  });
  app.put('/v1/me/:kind/:id', {
    onRequest: auth, preValidation: validateStateTypes, schema: { params, body }
  }, async (req, reply) => {
    const result = await repo.writeState(req.params.kind, req.uid, req.params.id, req.body.value, req.body.expectedVersion);
    if (result.status === 'not_found') return reply.code(404).send({ error: 'not_found' });
    if (result.status === 'conflict') return reply.code(409).send({ error: 'version_conflict', current: result.row });
    return result.row;
  });
}
module.exports = { registerUserStateRoutes };
