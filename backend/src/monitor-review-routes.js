'use strict';
const uuid = { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' };
const idParams = { type: 'object', additionalProperties: false, required: ['id'], properties: { id: uuid } };
const body = { type: 'object', additionalProperties: false, required: ['requestId', 'from', 'to', 'sha256', 'reason'], properties: {
  requestId: uuid, from: { type: 'string', enum: ['pending', 'reviewed', 'dismissed'] },
  to: { type: 'string', enum: ['pending', 'reviewed', 'dismissed'] },
  sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
  reason: { type: 'string', minLength: 1, maxLength: 500 }
} };
function registerMonitorReviewRoutes(app, { verify, store }) {
  if (typeof verify !== 'function' || !store || !['listPending', 'show', 'page', 'transition'].every(k => typeof store[k] === 'function')) throw new Error('MONITOR_REVIEW_CONFIG');
  app.decorateRequest('reviewActor', null);
  async function authorize(req, reply) {
    reply.header('Cache-Control', 'no-store');
    const match = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || '');
    if (!match) return reply.code(401).send({ error: 'unauthorized' });
    let token;
    try { token = await verify(match[1]); } catch (_) { return reply.code(401).send({ error: 'unauthorized' }); }
    if (!token || typeof token.uid !== 'string' || !token.uid || token.uid.length > 128 || token.uid.trim() !== token.uid || /[\u0000-\u001f\u007f]/.test(token.uid)) return reply.code(401).send({ error: 'unauthorized' });
    if (!Object.prototype.hasOwnProperty.call(token, 'radar_monitor_reviewer') || token.radar_monitor_reviewer !== true) return reply.code(403).send({ error: 'forbidden' });
    req.reviewActor = token.uid;
  }
  const prefix = '/v1/internal/monitor/discoveries';
  app.get(prefix, { onRequest: authorize, schema: { querystring: { type: 'object', additionalProperties: false, properties: { after: uuid } } } }, async req => store.listPending(req.query.after || null));
  app.get(prefix + '/:id', { onRequest: authorize, schema: { params: idParams } }, async (req, reply) => {
    const item = await store.show(req.params.id);
    return item || reply.code(404).send({ error: 'not_found' });
  });
  app.get(prefix + '/:id/pages/:number', { onRequest: authorize, schema: { params: { type: 'object', additionalProperties: false, required: ['id', 'number'], properties: { id: uuid, number: { type: 'integer', minimum: 1, maximum: 100000 } } } } }, async (req, reply) => {
    const item = await store.page(req.params.id, req.params.number);
    return item || reply.code(404).send({ error: 'not_found' });
  });
  async function strictBody(req, reply) {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || ['requestId', 'from', 'to', 'sha256', 'reason'].some(key => typeof req.body[key] !== 'string')) return reply.code(400).send({ error: 'invalid_request' });
  }
  app.post(prefix + '/:id/triage', { onRequest: authorize, preValidation: strictBody, schema: { params: idParams, body } }, async (req, reply) => {
    try { return await store.transition({ ...req.body, id: req.params.id, actor: req.reviewActor }); }
    catch (error) {
      if (error.message === 'REVIEW_NOT_FOUND') return reply.code(404).send({ error: 'not_found' });
      if (['REVIEW_HASH_CONFLICT', 'REVIEW_STATE_CONFLICT', 'REVIEW_REQUEST_CONFLICT'].includes(error.message)) return reply.code(409).send({ error: 'conflict' });
      if (['REVIEW_ID', 'REVIEW_ACTOR', 'REVIEW_TEXT', 'REVIEW_HASH', 'REVIEW_TRANSITION'].includes(error.message)) return reply.code(400).send({ error: 'invalid_request' });
      throw error;
    }
  });
}
module.exports = { registerMonitorReviewRoutes };
