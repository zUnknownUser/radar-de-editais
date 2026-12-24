'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const id = '11111111-1111-4111-8111-111111111111';
test('routes validate inputs and scope state to verified identity', async () => {
const calls = [];
const repo = {
list: async (...args) => { calls.push(['list', ...args]); return []; },
detail: async () => null,
state: async (...args) => { calls.push(['state', ...args]); return []; },
writeState: async (...args) => { calls.push(['write', ...args]); return { status: 'conflict', row: { id, value: true, version: 2 } }; }
};
const verify = async token => { if (token !== 'good') throw new Error('bad'); return { uid: 'verified-user' }; };
const app = createApp({ repo, verify });
try {
let r = await app.inject({ method: 'GET', url: '/v1/me/favorites' });
assert.equal(r.statusCode, 401);
assert.equal(calls.length, 0);
r = await app.inject({ method: 'GET', url: '/v1/me/favorites', headers: { authorization: 'Bearer bad' } });
assert.equal(r.statusCode, 401);
r = await app.inject({ method: 'GET', url: '/v1/me/favorites', headers: { authorization: 'Bearer good' } });
assert.equal(r.statusCode, 200);
assert.equal(r.headers['cache-control'], 'no-store');
assert.deepEqual(calls.pop(), ['state', 'favorites', 'verified-user', 20, 0]);
r = await app.inject({ method: 'GET', url: '/v1/opportunities?q=teste&limit=2' });
assert.equal(r.statusCode, 200);
assert.deepEqual(calls.pop(), ['list', 'teste', 2, 0]);
r = await app.inject({ method: 'GET', url: '/v1/opportunities?limit=101' });
assert.equal(r.statusCode, 400);
r = await app.inject({ method: 'PUT', url: '/v1/me/progress/' + id, headers: { authorization: 'Bearer good' }, payload: { value: true, expectedVersion: 1, uid: 'other' } });
assert.equal(r.statusCode, 400);
r = await app.inject({ method: 'PUT', url: '/v1/me/progress/' + id, headers: { authorization: 'Bearer good' }, payload: { value: false, expectedVersion: 1 } });
assert.equal(r.statusCode, 409);
assert.equal(r.json().current.version, 2);
assert.deepEqual(calls.pop(), ['write', 'progress', 'verified-user', id, false, 1]);
r = await app.inject({ method: 'GET', url: '/v1/opportunities/' + id });
assert.equal(r.statusCode, 404);
} finally { await app.close(); }
});
