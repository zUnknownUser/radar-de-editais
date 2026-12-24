'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const id = '11111111-1111-4111-8111-111111111111';
const headers = { authorization: 'Bearer good' };

test('health stays public and all catalog routes require a verified user before repository access', async () => {
  const calls = [];
  const tokens = [];
  const repo = {
    list: async (...args) => { calls.push(['list', ...args]); return [{ id }]; },
    filters: async () => { calls.push(['filters']); return { boards: [], ufs: [], areas: [] }; },
    count: async (...args) => { calls.push(['count', ...args]); return 0; },
    detail: async key => { calls.push(['detail', key]); return { id: key, sections: [] }; }
  };
  const verify = async token => {
    tokens.push(token);
    if (token === 'missing-uid') return {};
    if (token === 'anonymous') return { uid: 'temporary', firebase: { sign_in_provider: 'anonymous' } };
    if (token !== 'good') throw Object.assign(new Error('invalid token'), { code: 'auth/invalid-id-token' });
    return { uid: 'verified-user' };
  };
  const app = createApp({ repo, verify });
  try {
    const health = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(health.statusCode, 200);
    assert.deepEqual(health.json(), { status: 'ok' });
    assert.deepEqual(tokens, []);

    for (const url of ['/v1/opportunities', '/v1/opportunities/' + id, '/v1/opportunities/count', '/v1/opportunities/filters']) {
      for (const authorization of [undefined, 'Basic good', 'Bearer bad', 'Bearer missing-uid', 'Bearer anonymous']) {
        const response = await app.inject({ method: 'GET', url, headers: authorization ? { authorization } : {} });
        assert.equal(response.statusCode, 401);
        assert.deepEqual(response.json(), { error: 'unauthorized' });
        assert.equal(response.headers['cache-control'], 'no-store');
        assert.deepEqual(calls, []);
      }
    }
    const list = await app.inject({ method: 'GET', url: '/v1/opportunities', headers });
    assert.equal(list.statusCode, 200);
    assert.equal(list.headers['cache-control'], 'no-store');
    assert.deepEqual(list.json(), { items: [{ id }], nextOffset: null });
    const detail = await app.inject({ method: 'GET', url: '/v1/opportunities/' + id, headers });
    assert.equal(detail.statusCode, 200);
    assert.equal(detail.headers['cache-control'], 'no-store');
    assert.deepEqual(detail.json(), { id, sections: [] });
    const filters = await app.inject({ method: 'GET', url: '/v1/opportunities/filters', headers });
    assert.equal(filters.statusCode, 200);
    assert.equal(filters.headers['cache-control'], 'no-store');
    assert.deepEqual(filters.json(), { boards: [], ufs: [], areas: [] });
    const count = await app.inject({ method: 'GET', url: '/v1/opportunities/count', headers });
    assert.equal(count.statusCode, 200);
    assert.equal(count.headers['cache-control'], 'no-store');
    assert.deepEqual(count.json(), { count: 0 });
    assert.deepEqual(calls, [['list', '', 21, 0, {}], ['detail', id], ['filters'], ['count', '', {}]]);
    assert.deepEqual(tokens, [...Array(4).fill(['bad','missing-uid','anonymous']).flat(), ...Array(4).fill('good')]);
  } finally { await app.close(); }
});

test('routes validate inputs and scope state to verified identity', async () => {
const calls = [];
const repo = {
list: async (...args) => { calls.push(['list', ...args]); return []; },
detail: async () => null,
state: async (...args) => { calls.push(['state', ...args]); return []; },
writeState: async (...args) => { calls.push(['write', ...args]); return { status: 'conflict', row: { id, value: true, version: 2 } }; }
};
const verify = async token => { if (token !== 'good') throw Object.assign(new Error('bad'), { code: 'auth/invalid-id-token' }); return { uid: 'verified-user' }; };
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
assert.deepEqual(calls.pop(), ['state', 'favorites', 'verified-user', 21, 0]);
r = await app.inject({ method: 'GET', url: '/v1/opportunities?q=teste&limit=2', headers });
assert.equal(r.statusCode, 200);
assert.deepEqual(calls.pop(), ['list', 'teste', 3, 0, {}]);
r = await app.inject({ method: 'GET', url: '/v1/opportunities?limit=101', headers });
assert.equal(r.statusCode, 400);
assert.equal(r.headers['cache-control'], 'no-store');
assert.deepEqual(calls, []);
r = await app.inject({ method: 'PUT', url: '/v1/me/progress/' + id, headers: { authorization: 'Bearer good' }, payload: { value: true, expectedVersion: 1, uid: 'other' } });
assert.equal(r.statusCode, 400);
r = await app.inject({ method: 'PUT', url: '/v1/me/progress/' + id, headers: { authorization: 'Bearer good' }, payload: { value: false, expectedVersion: 1 } });
assert.equal(r.statusCode, 409);
assert.equal(r.json().current.version, 2);
assert.deepEqual(calls.pop(), ['write', 'progress', 'verified-user', id, false, 1]);
r = await app.inject({ method: 'GET', url: '/v1/opportunities/' + id, headers });
assert.equal(r.statusCode, 404);
assert.equal(r.headers['cache-control'], 'no-store');
} finally { await app.close(); }
});

test('state writes reject malformed JSON types without calling the repository', async t => {
  let calls = 0;
  const app = createApp({
    repo: { writeState() { calls++; } }, verify: async () => ({ uid: 'reader' })
  });
  t.after(() => app.close());
  for (const kind of ['favorites','progress']) {
    const url = '/v1/me/' + kind + '/' + id;
    for (const bad of [null, 0, 1, 'false', 'true', [true], {}]) {
      const r = await app.inject({ method: 'PUT', url, headers, payload: { value: bad, expectedVersion: 0 } });
      assert.equal(r.statusCode, 400);
    }
    for (const bad of [null, true, '0', [1], 1.4, -1, 2147483647]) {
      const r = await app.inject({ method: 'PUT', url, headers, payload: { value: false, expectedVersion: bad } });
      assert.equal(r.statusCode, 400);
    }
  }
  assert.equal(calls, 0);
});

test('the continuation beyond 10000 works for both endpoints and exact final pages stop', async t => {
  function rows(size, offset) {
    const count = offset === 10000 ? size : size - 1;
    return Array.from({length: count}, (_, n) => ({ id: n + offset }));
  }
  const app = createApp({
    repo: { list: (_, n, start) => rows(n, start), state: (_, uid, n, start) => rows(n, start) },
    verify: async () => ({ uid: 'reader' })
  });
  t.after(() => app.close());
  for (const [route, limit] of [['/v1/opportunities',20], ['/v1/me/progress',100]]) {
    const read = offset => app.inject({ url: route + '?offset=' + offset + '&limit=' + limit, headers });
    const first = (await read(10000)).json();
    assert.equal(first.items.length, limit);
    assert.equal(first.nextOffset, 10000 + limit);
    const next = await read(first.nextOffset);
    assert.equal(next.statusCode, 200);
    assert.equal(next.json().items.length, limit);
    assert.equal(next.json().nextOffset, null);
    assert.equal((await read('9007199254740992')).statusCode, 400);
  }
});

test('liveness, readiness, verifier failures and sanitized error reporting are distinct', async t => {
  const logs = [];
  let online = false;
  const fail = () => { throw new Error('sensitive details'); };
  const app = createApp({
    repo: { ready: () => { if (!online) fail(); }, detail: fail },
    verify: async token => {
      if (token === 'good') return { uid: 'reader' };
      if (token === 'certs') {
        throw Object.assign(new Error('Error fetching public keys for Google certs: sensitive details'), { code: 'auth/argument-error' });
      }
      throw Object.assign(new Error('sensitive details'), { code: token });
    },
    report: entry => logs.push(entry)
  });
  t.after(() => app.close());
  const get = (url, token) => app.inject({ url, headers: { authorization: 'Bearer ' + token } });
  assert.equal((await get('/health')).statusCode, 200);
  assert.equal((await get('/ready')).statusCode, 503);
  online = true;
  assert.equal((await get('/ready')).statusCode, 200);
  for (const code of ['auth/argument-error','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled']) {
    assert.equal((await get('/v1/opportunities', code)).statusCode, 401);
  }
  for (const code of ['certs', 'ETIMEDOUT', 'auth/internal-error', 'app/network-error', 'auth/insufficient-permission']) {
    const result = await get('/v1/me/progress', code);
    assert.equal(result.statusCode, 503);
    assert.equal(result.headers['retry-after'], '5');
    assert.deepEqual(result.json(), { error: 'service_unavailable' });
  }
  assert.equal((await get('/v1/opportunities/' + id + '?q=private', 'good')).statusCode, 500);
  assert.equal(logs.length, 7);
  assert.doesNotMatch(JSON.stringify(logs), /sensitive|11111111|private|ETIMEDOUT|Bearer/);
});
