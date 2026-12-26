'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const { randomUUID } = require('node:crypto');
const { registerDiscoveryTriageRoutes } = require('../src/http/discovery-triage-routes');

test('triage route requires reviewer and binds actor to the verified UID', async () => {
  const app = Fastify({ logger: false, ajv: { customOptions: { removeAdditional: false } } });
  const calls = [];
  let failure;
  const verify = async token => {
    if (token === 'bad') throw Object.assign(new Error('invalid'), { code: 'auth/invalid-id-token' });
    return { uid: token === 'baduid' ? ' actor ' : 'actor',
      firebase: { sign_in_provider: token === 'anon' ? 'anonymous' : 'password' },
      radar_monitor_reviewer: token === 'review' || token === 'anon' || token === 'baduid' };
  };
  registerDiscoveryTriageRoutes(app, { verify, transition: async args => {
    calls.push(args);
    if (failure) throw new Error(failure);
    return { eventId: '1', state: args.to, currentState: args.to, reused: false };
  } });
  const path = '/v1/internal/discovery/candidates/' + 'a'.repeat(64) + '/triage';
  const body = { requestId: randomUUID(), from: 'pending', to: 'reviewed', reason: 'Checked' };
  const send = (token, payload = body, url = path) => app.inject({
    method: 'POST', url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload
  });
  try {
    assert.equal((await send(null)).statusCode, 401);
    assert.equal((await send('bad')).statusCode, 401);
    assert.equal((await send('anon')).statusCode, 401);
    assert.equal((await send('ordinary')).statusCode, 403);
    assert.equal((await send('baduid')).statusCode, 401);
    assert.equal((await send('review', { ...body, actor: 'other' })).statusCode, 400);
    assert.equal((await send('review', { ...body, reason: 7 })).statusCode, 400);
    assert.equal((await send('review', { ...body, requestId: 'bad' })).statusCode, 400);
    assert.equal((await send('review', body, '/v1/internal/discovery/candidates/bad/triage')).statusCode, 400);
    assert.equal(calls.length, 0);
    const response = await send('review');
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(calls[0].actor, 'actor');
    assert.equal(calls[0].fingerprint, 'a'.repeat(64));
    assert.equal(calls[0].requestId, body.requestId);
    failure = 'DISCOVERY_REVIEW_NOT_FOUND';
    assert.equal((await send('review')).statusCode, 404);
    failure = 'DISCOVERY_REVIEW_STATE_CONFLICT';
    assert.equal((await send('review')).statusCode, 409);
    failure = 'DISCOVERY_REVIEW_TEXT';
    assert.equal((await send('review')).statusCode, 400);
  } finally { await app.close(); }
});

test('createApp exposes triage only with explicit transition injection', async () => {
  const { createApp } = require('../src/app');
  const verify = async () => ({ uid: 'reviewer', firebase: { sign_in_provider: 'password' }, radar_monitor_reviewer: true });
  const opts = { repo: {}, verify, report: () => {} };
  const req = { method: 'POST', url: '/v1/internal/discovery/candidates/' + 'a'.repeat(64) + '/triage',
    headers: { authorization: 'Bearer valid' }, payload: { requestId: randomUUID(), from: 'pending', to: 'reviewed', reason: 'Checked' } };
  let app = createApp(opts);
  try { assert.equal((await app.inject(req)).statusCode, 404); } finally { await app.close(); }
  app = createApp({ ...opts, discoveryTransition: async args => ({ actor: args.actor }) });
  try {
    const result = await app.inject(req);
    assert.equal(result.statusCode, 200);
    assert.equal(result.json().actor, 'reviewer');
  } finally { await app.close(); }
});

