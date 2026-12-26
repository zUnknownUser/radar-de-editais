'use strict';
const { reviewerGuard } = require('./discovery-auth');
const { sourceNames } = require('../discovery/sources');

function registerDiscoveryRoutes(app, { verify, read }) {
  if (typeof verify !== 'function' || typeof read !== 'function') throw new Error('DISCOVERY_ROUTE_CONFIG');
  const authorize = reviewerGuard(verify);
  const sourceProperty = { type: 'string', enum: sourceNames };
  const sourceQuery = { type: 'object', additionalProperties: false, properties: { source: sourceProperty } };
  const prefix = '/v1/internal/discovery';
  const noQuery = { type: 'object', additionalProperties: false, properties: {} };
  app.get(prefix + '/sources', { onRequest: authorize, schema: { querystring: noQuery } }, async () => ({ sources: sourceNames }));
  app.get(prefix + '/coverage', { onRequest: authorize, schema: { querystring: noQuery } }, async () => read(['coverage']));
  app.get(prefix + '/status', { onRequest: authorize, schema: { querystring: sourceQuery } }, async req => read(['status'], req.query.source));
  app.get(prefix + '/candidates', { onRequest: authorize, schema: { querystring: {
    type: 'object', additionalProperties: false, properties: {
      source: sourceProperty,
      state: { type: 'string', enum: ['pending', 'reviewed', 'dismissed'] },
      cursor: { type: 'string', minLength: 1, maxLength: 145 }
    }
  } } }, async (req, reply) => {
    try { return await read(['list', req.query.state || 'pending', req.query.cursor], req.query.source); }
    catch (err) {
      if (err.message === 'USAGE') return reply.code(400).send({ error: 'invalid_cursor' });
      throw err;
    }
  });
  app.get(prefix + '/candidates/:fingerprint', { onRequest: authorize, schema: {
    querystring: sourceQuery,
    params: { type: 'object', additionalProperties: false, required: ['fingerprint'], properties: { fingerprint: { type: 'string', pattern: '^[0-9a-f]{64}$' } } }
  } }, async (req, reply) => {
    try { return await read(['inspect', req.params.fingerprint], req.query.source); }
    catch (err) {
      if (err.message === 'NOT_FOUND') return reply.code(404).send({ error: 'not_found' });
      throw err;
    }
  });
}
module.exports = { registerDiscoveryRoutes };
