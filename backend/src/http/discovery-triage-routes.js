'use strict';
const { reviewerGuard } = require('./discovery-auth');
const { sourceNames } = require('../discovery/sources');

// Explicitly registered internal route; triage does not publish or ingest.
function registerDiscoveryTriageRoutes(app, { verify, transition }) {
  if (typeof verify !== 'function' || typeof transition !== 'function') throw new Error('DISCOVERY_TRIAGE_CONFIG');
  app.decorateRequest('discoveryActor', null);
  const authorize = reviewerGuard(verify, { bindActor: true });
  const keys = ['requestId', 'from', 'to', 'reason'];
  async function strictBody(req, reply) {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) ||
        Object.keys(req.body).some(k => !keys.includes(k)) || keys.some(k => typeof req.body[k] !== 'string'))
      return reply.code(400).send({ error: 'invalid_request' });
  }
  const schema = {
    querystring: { type: 'object', additionalProperties: false, properties: { source: { type: 'string', enum: sourceNames } } },
    params: { type: 'object', additionalProperties: false, required: ['fingerprint'],
      properties: { fingerprint: { type: 'string', pattern: '^[0-9a-f]{64}$' } } },
    body: { type: 'object', additionalProperties: false, required: keys, properties: {
      requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' },
      from: { type: 'string', enum: ['pending', 'reviewed', 'dismissed'] },
      to: { type: 'string', enum: ['pending', 'reviewed', 'dismissed'] },
      reason: { type: 'string', minLength: 1, maxLength: 500 }
    } }
  };
  app.post('/v1/internal/discovery/candidates/:fingerprint/triage',
    { onRequest: authorize, preValidation: strictBody, schema }, async (req, reply) => {
      try {
        return await transition({ ...req.body, source: req.query.source, fingerprint: req.params.fingerprint, actor: req.discoveryActor });
      } catch (err) {
        if (err.message === 'DISCOVERY_REVIEW_NOT_FOUND') return reply.code(404).send({ error: 'not_found' });
        if (['DISCOVERY_REVIEW_STATE_CONFLICT', 'DISCOVERY_REVIEW_REQUEST_CONFLICT'].includes(err.message))
          return reply.code(409).send({ error: 'conflict' });
        if (['DISCOVERY_REVIEW_HASH', 'DISCOVERY_REVIEW_ID', 'DISCOVERY_REVIEW_ACTOR',
             'DISCOVERY_REVIEW_TEXT', 'DISCOVERY_REVIEW_TRANSITION'].includes(err.message))
          return reply.code(400).send({ error: 'invalid_request' });
        throw err;
      }
    });
}

module.exports = { registerDiscoveryTriageRoutes };

