'use strict';
const Fastify = require('fastify');
const { registerMonitorReviewRoutes } = require('./http/monitor-review-routes');
const { makeAuth } = require('./http/auth');
const { registerCatalogRoutes } = require('./http/catalog-routes');
const { registerUserStateRoutes } = require('./http/user-state-routes');

function createApp({ repo, verify, monitorReviewStore = null, report = console.error }) {
  const app = Fastify({ logger: false, bodyLimit: 16384, ajv: { customOptions: { removeAdditional: false } } });
  app.setErrorHandler((err, req, reply) => {
    if (err.validation) return reply.code(400).send({ error: 'invalid_request' });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: 'invalid_request' });
    const unavailable = err.statusCode === 503;
    // Log route templates only. Tokens, query strings, SQL, UIDs and raw error
    // messages must not be written to the service logs.
    const event = unavailable ? 'verification_unavailable' : 'internal_error';
    report({ event, method: req.method, route: req.routeOptions.url, requestId: req.id });
    if (unavailable) return reply.header('Retry-After', '5').code(503).send({ error: 'service_unavailable' });
    return reply.code(500).send({ error: 'internal_error' });
  });

  const auth = makeAuth(verify);
  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/ready', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      await repo.ready();
      return { status: 'ok' };
    } catch {
      report({ event: 'database_unavailable', requestId: req.id });
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
  registerCatalogRoutes(app, { repo, auth });
  registerUserStateRoutes(app, { repo, auth });
  if (monitorReviewStore !== null) registerMonitorReviewRoutes(app, { verify, store: monitorReviewStore });
  return app;
}
module.exports = { createApp };
