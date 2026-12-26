'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const { registerDiscoveryRoutes } = require('../src/http/discovery-routes');

test('discovery routes are authenticated, bounded and read-only', async () => {
  const calls = [];
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false } } });
  const verify = async token => {
    if (token === 'reviewer') return { uid: 'user', radar_monitor_reviewer: true };
    if (token === 'ordinary') return { uid: 'user' };
    throw Object.assign(new Error('bad token'), { code: 'auth/invalid-id-token' });
  };
  const read = async args => {
    calls.push(args);
    if (args[0] === 'inspect' && args[1] === 'f'.repeat(64)) throw new Error('NOT_FOUND');
    return { args };
  };
  registerDiscoveryRoutes(app, { verify, read });
  const base = '/v1/internal/discovery';
  const headers = { authorization: 'Bearer reviewer' };
  try {
    let r = await app.inject({ method: 'GET', url: base + '/status' });
    assert.equal(r.statusCode, 401);
    assert.equal(r.headers['cache-control'], 'no-store');
    r = await app.inject({ method: 'GET', url: base + '/status', headers: { authorization: 'Bearer ordinary' } });
    assert.equal(r.statusCode, 403);
    assert.equal(calls.length, 0);
    r = await app.inject({ method: 'GET', url: base + '/sources' });
    assert.equal(r.statusCode, 401);
    r = await app.inject({ method: 'GET', url: base + '/sources', headers: { authorization: 'Bearer ordinary' } });
    assert.equal(r.statusCode, 403);
    r = await app.inject({ method: 'GET', url: base + '/sources', headers });
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.deepEqual(r.json(), { sources: ['olimpia-sp', 'iguape-sp', 'receita-federal-2026', 'ufopa-pa', 'ufsm-rs',
      'ufc-ce', 'jaguariaiva-pr'] });
    r = await app.inject({ method: 'GET', url: base + '/sources?extra=1', headers });
    assert.equal(r.statusCode, 400);
    assert.equal(calls.length, 0);
    const coverage = base + '/coverage';
    assert.equal((await app.inject({ url: coverage })).statusCode, 401);
    assert.equal((await app.inject({ url: coverage, headers: { authorization: 'Bearer ordinary' } })).statusCode, 403);
    assert.equal((await app.inject({ url: coverage + '?source=iguape-sp', headers })).statusCode, 400);
    assert.equal(calls.length, 0);
    r = await app.inject({ url: coverage, headers });
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.deepEqual(r.json().args, ['coverage']);
    r = await app.inject({ method: 'GET', url: base + '/status', headers });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json().args, ['status']);
    r = await app.inject({ method: 'GET', url: base + '/candidates?state=reviewed', headers });
    assert.deepEqual(r.json().args, ['list', 'reviewed', null]);
    const before = calls.length;
    for (const query of ['?offset=-1', '?offset=1000000', '?offset=1.5', '?extra=1']) {
      r = await app.inject({ method: 'GET', url: base + '/candidates' + query, headers });
      assert.equal(r.statusCode, 400);
    }
    r = await app.inject({ method: 'GET', url: base + '/candidates/not-a-hash', headers });
    assert.equal(r.statusCode, 400);
    assert.equal(calls.length, before);
    r = await app.inject({ method: 'GET', url: base + '/candidates/' + 'a'.repeat(64), headers });
    assert.deepEqual(r.json().args, ['inspect', 'a'.repeat(64)]);
    r = await app.inject({ method: 'GET', url: base + '/candidates/' + 'f'.repeat(64), headers });
    assert.equal(r.statusCode, 404);
    r = await app.inject({ method: 'POST', url: base + '/candidates', headers });
    assert.equal(r.statusCode, 404);
  } finally { await app.close(); }
});

test('createApp keeps discovery routes absent unless explicitly injected', async () => {
  const { createApp } = require('../src/app');
  const verify = async () => ({ uid: 'reviewer', radar_monitor_reviewer: true });
  const opts = { repo: {}, verify, report: () => {} };
  const headers = { authorization: 'Bearer valid' };
  let app = createApp(opts);
  try {
    const r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/status', headers });
    assert.equal(r.statusCode, 404);
  } finally { await app.close(); }
  app = createApp({ ...opts, discoveryRead: async args => ({ args }) });
  try {
    const r = await app.inject({ method: 'GET', url: '/v1/internal/discovery/status', headers });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json().args, ['status']);
  } finally { await app.close(); }
  assert.throws(() => createApp({ ...opts, discoveryRead: {} }), /DISCOVERY_ROUTE_CONFIG/);
});

