'use strict';
const Fastify = require('fastify');
const { registerMonitorReviewRoutes } = require('./monitor-review-routes');
const uuid = { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' };
const page = { type: 'object', additionalProperties: false, properties: { limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 }, offset: { type: 'integer', minimum: 0, maximum: 10000, default: 0 } } };
const kind = { type: 'string', enum: ['favorites', 'progress'] };
const params = { type: 'object', additionalProperties: false, required: ['kind', 'id'], properties: { kind, id: uuid } };
const body = { type: 'object', additionalProperties: false, required: ['value', 'expectedVersion'], properties: { value: { type: 'boolean' }, expectedVersion: { type: 'integer', minimum: 0, maximum: 2147483646 } } };
function createApp({ repo, verify, monitorReviewStore = null }) {
const app = Fastify({ logger: false, bodyLimit: 16384, ajv: { customOptions: { removeAdditional: false } } });
app.setErrorHandler((err, req, reply) => {
if (err.validation) return reply.code(400).send({ error: 'invalid_request' });
if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: 'invalid_request' });
return reply.code(500).send({ error: 'internal_error' });
});
async function auth(req, reply) {
reply.header('Cache-Control', 'no-store');
const match = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || '');
if (!match) return reply.code(401).send({ error: 'unauthorized' });
try {
const token = await verify(match[1]);
if (!token || typeof token.uid !== 'string' || token.uid.length < 1 || token.uid.length > 128) throw new Error('invalid uid');
req.uid = token.uid;
} catch (_) { return reply.code(401).send({ error: 'unauthorized' }); }
}
app.get('/health', async () => ({ status: 'ok' }));
const searchQuery = { ...page, properties: { ...page.properties, q: { type: 'string', maxLength: 100, default: '' } } };
app.get('/v1/opportunities', { schema: { querystring: searchQuery } }, async req => {
const { q, limit, offset } = req.query;
const items = await repo.list(q.trim(), limit, offset);
return { items, nextOffset: items.length === limit ? offset + limit : null };
});
app.get('/v1/opportunities/:id', { schema: { params: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: uuid } } } }, async (req, reply) => {
const item = await repo.detail(req.params.id);
return item || reply.code(404).send({ error: 'not_found' });
});
app.get('/v1/me/:kind', { preHandler: auth, schema: { params: { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind } }, querystring: page } }, async req => {
const { limit, offset } = req.query;
const items = await repo.state(req.params.kind, req.uid, limit, offset);
return { items, nextOffset: items.length === limit ? offset + limit : null };
});
app.put('/v1/me/:kind/:id', { preHandler: auth, schema: { params, body } }, async (req, reply) => {
const result = await repo.writeState(req.params.kind, req.uid, req.params.id, req.body.value, req.body.expectedVersion);
if (result.status === 'not_found') return reply.code(404).send({ error: 'not_found' });
if (result.status === 'conflict') return reply.code(409).send({ error: 'version_conflict', current: result.row });
return result.row;
});
if (monitorReviewStore !== null) registerMonitorReviewRoutes(app, { verify, store: monitorReviewStore });
return app;
}
module.exports = { createApp };
