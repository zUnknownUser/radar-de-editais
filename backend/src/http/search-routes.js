'use strict';
const { uuid, page } = require('./schemas');
const empty = { type: 'object', additionalProperties: false, properties: {} };
const params = { type: 'object', additionalProperties: false, required: ['id'], properties: { id: uuid } };

function send(reply, data) {
  if (!data) return reply.code(404).send({ error: 'not_found' });
  if (data.unavailable) return reply.header('Retry-After', '15').code(503).send({ error: 'search_unavailable' });
  if (data.limited) return reply.header('Retry-After', '60').code(429).send({ error: 'search_limited' });
  return data;
}

function registerSearchRoutes(app, { auth, searches }) {
  app.post('/v1/searches', { onRequest: auth, bodyLimit: 1024, schema: { querystring: empty } },
    async (req, reply) => {
      // No implicit type coercion, arbitrary URL, host, UID or source selection.
      const input = req.body;
      const q = typeof input?.q === 'string' ? input.q.trim().normalize('NFC') : '';
      if (!q || Object.keys(input).length !== 1 || !q.isWellFormed() || [...q].length < 2 ||
          [...q].length > 100 || !/[\p{L}\p{N}]/u.test(q) || /\p{Cc}/u.test(input.q))
        return reply.code(400).send({ error: 'invalid_request' });
      return send(reply, await searches.start(req.uid, q));
    });
  app.get('/v1/searches/latest', { onRequest: auth, schema: { querystring: empty } },
    async req => searches.latest(req.uid));
  app.get('/v1/searches/:id', { onRequest: auth, schema: { params, querystring: empty } },
    async (req, reply) => send(reply, await searches.status(req.uid, req.params.id)));
  app.get('/v1/searches/:id/documents', { onRequest: auth, schema: { params, querystring: page } },
    async (req, reply) => {
      const { limit, offset } = req.query;
      return send(reply, await searches.documents(req.uid, req.params.id, limit, offset));
    });
}

module.exports = { registerSearchRoutes };
