'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, getEventListeners } = require('node:events');
const dns = require('node:dns/promises');
const { fetchBody } = require('../src/discovery/fetch-body');
const { OLIMPIA_ENDPOINT, IGUAPE_BASE } = require('../src/discovery/endpoints');

const publicDns = async () => ['8.8.8.8'];

function fakeGet({ status = 200, headers = {}, chunks = [], event = 'end', complete = true } = {}) {
  return (_url, _options, callback) => {
    const req = new EventEmitter();
    req.destroy = () => {};
    process.nextTick(() => {
      const res = new EventEmitter();
      res.statusCode = status;
      res.headers = headers;
      res.complete = complete;
      res.destroy = () => {};
      callback(res);
      for (const chunk of chunks) res.emit('data', chunk);
      res.emit(event);
    });
    return req;
  };
}

function simulate(config) {
  return fetchBody(OLIMPIA_ENDPOINT, fakeGet(config), publicDns);
}

test('only exact adapter URLs reach DNS, with no credentials, queries, fragments or normalization', async () => {
  let calls = 0;
  const never = () => { calls++; throw new Error('unexpected call'); };
  for (const endpoint of [
    null, new URL(OLIMPIA_ENDPOINT), 'https://example.test/', 'https://127.0.0.1/',
    OLIMPIA_ENDPOINT.replace('https:', 'http:'), OLIMPIA_ENDPOINT.replace('https://', 'https://user@'),
    OLIMPIA_ENDPOINT.replace('/dataset/', ':443/dataset/'), OLIMPIA_ENDPOINT.replace('/dataset/', '/./dataset/'),
    OLIMPIA_ENDPOINT + '?', OLIMPIA_ENDPOINT + '#', OLIMPIA_ENDPOINT + '?token=test', OLIMPIA_ENDPOINT + '#test',
    IGUAPE_BASE, IGUAPE_BASE + '1899', IGUAPE_BASE + '2101', IGUAPE_BASE + '02026', IGUAPE_BASE + '2026/',
    IGUAPE_BASE + '2026\n', IGUAPE_BASE + '2026?x=1', IGUAPE_BASE + '2026/../2026'
  ]) await assert.rejects(fetchBody(endpoint, never, never), /DISCOVERY_CONFIG/);
  assert.equal(calls, 0);
});

test('approved URLs pin a public address without sharing sockets and keep TLS hostname verification', async () => {
  for (const endpoint of [OLIMPIA_ENDPOINT, IGUAPE_BASE + '1900', IGUAPE_BASE + '2026', IGUAPE_BASE + '2100']) {
    const ips = ['8.8.8.8', '1.1.1.1'];
    const hosts = [];
    const resolve = async host => { hosts.push(host); return ips; };
    const simulateGet = fakeGet({ chunks: [Buffer.from('{}')] });
    let url, options;
    const get = (target, opts, callback) => {
      url = target;
      options = opts;
      return simulateGet(target, opts, callback);
    };
    assert.equal(await fetchBody(endpoint, get, resolve), '{}');
    assert.equal(url.href, endpoint);
    assert.deepEqual(hosts, [url.hostname]);
    assert.equal(options.servername, url.hostname);
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.agent, false);
    assert.equal(options.autoSelectFamily, false);
    assert.equal(options.family, 4);
    assert.equal(options.headers['Accept-Encoding'], 'identity');
    ips[0] = '127.0.0.1';
    const lookup = [];
    options.lookup(url.hostname, {}, (...values) => lookup.push(values));
    assert.deepEqual(lookup, [[null, '8.8.8.8', 4]]);
  }
});

test('empty, mixed, private and invalid DNS replies fail before HTTPS', async () => {
  let calls = 0;
  const never = () => { calls++; throw new Error('unexpected request'); };
  for (const ips of [null, [], ['127.0.0.1'], ['8.8.8.8', '10.0.0.1'], ['169.254.169.254'], ['::1'], ['192.0.2.1'], ['bogus']]) {
    await assert.rejects(fetchBody(OLIMPIA_ENDPOINT, never, async () => ips), /DISCOVERY_NETWORK/);
  }
  await assert.rejects(fetchBody(OLIMPIA_ENDPOINT, never, async () => { throw new Error('private detail'); }), { message: 'DISCOVERY_NETWORK' });
  assert.equal(calls, 0);
});

test('bounded fetch preserves bytes including a BOM and UTF-8 characters split across chunks', async () => {
  const bytes = Buffer.from('\uFEFF{"a":"Olímpia"}');
  const body = await simulate({ headers: { 'content-length': String(bytes.length) }, chunks: Array.from(bytes, n => Buffer.from([n])) });
  assert.deepEqual(Buffer.from(body), bytes);
  const max = Buffer.alloc(2097152, 'a');
  assert.equal((await simulate({ headers: { 'transfer-encoding': 'chunked' }, chunks: [max] })).length, max.length);
});

test('redirects, encoding and invalid or excessive lengths fail closed', async () => {
  for (const config of [
    { status: 302, headers: { location: 'https://example.test/other' } },
    { headers: { 'content-encoding': 'gzip' } },
    { headers: { 'transfer-encoding': 'gzip, chunked' } },
    { headers: { 'transfer-encoding': 'chunked', 'content-length': '2' } },
    { headers: { 'content-length': 'bad' } }, { headers: { 'content-length': '2097153' } },
    { headers: { 'content-length': '1' } }, { headers: { 'content-length': '3' } }
  ]) await assert.rejects(simulate({ ...config, chunks: [Buffer.from('{}')] }), /DISCOVERY_RESPONSE/);
});

test('empty or invalid UTF-8 data cannot be silently replaced', async () => {
  for (const data of [[], [0xc0, 0x80], [0xff], [0xed, 0xa0, 0x80], [0xf0, 0x9f]]) {
    await assert.rejects(simulate({ chunks: [Buffer.from(data)] }), /DISCOVERY_RESPONSE/);
  }
});

test('oversized streamed body, abort and synchronous network errors fail', async () => {
  await assert.rejects(simulate({ chunks: [Buffer.alloc(2097152), Buffer.from('a')] }), /DISCOVERY_SIZE/);
  await assert.rejects(simulate({ complete: false, chunks: [Buffer.from('{}')] }), /DISCOVERY_NETWORK/);
  for (const event of ['aborted', 'error', 'close']) {
    await assert.rejects(simulate({ event }), /DISCOVERY_NETWORK/);
  }
  await assert.rejects(fetchBody(OLIMPIA_ENDPOINT, () => { throw new Error('detail'); }, publicDns), /DISCOVERY_NETWORK/);
});

test('DNS completing after the total deadline never starts HTTPS', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let release, calls = 0;
  const resolve = () => new Promise(done => { release = done; });
  const pending = fetchBody(OLIMPIA_ENDPOINT, () => { calls++; }, resolve);
  const rejection = assert.rejects(pending, /DISCOVERY_TIMEOUT/);
  t.mock.timers.tick(30000);
  await rejection;
  release(['8.8.8.8']);
  await Promise.resolve();
  assert.equal(calls, 0);
});

test('a request that times out before headers discards any late response', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const req = new EventEmitter();
  const res = new EventEmitter();
  req.destroy = t.mock.fn();
  res.destroy = t.mock.fn();
  let reply;
  const pending = fetchBody(OLIMPIA_ENDPOINT, (_url, _options, callback) => {
    reply = callback;
    return req;
  }, publicDns);
  const rejection = assert.rejects(pending, /DISCOVERY_TIMEOUT/);
  await Promise.resolve();
  t.mock.timers.tick(30000);
  await rejection;
  reply(res);
  res.emit('error', new Error('late response'));
  assert.equal(req.destroy.mock.callCount(), 1);
  assert.equal(res.destroy.mock.callCount(), 1);
  assert.equal(res.listenerCount('data'), 0);
});

test('DNS and response share one deadline, even after partial data', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const req = new EventEmitter();
  const res = new EventEmitter();
  let requestDestroyed = 0, responseDestroyed = 0, reply;
  req.destroy = () => { requestDestroyed++; };
  res.destroy = () => { responseDestroyed++; };
  res.statusCode = 200;
  res.headers = {};
  let release;
  const pending = fetchBody(OLIMPIA_ENDPOINT, (_url, _options, callback) => {
    reply = callback;
    return req;
  }, () => new Promise(done => { release = done; }));
  const rejection = assert.rejects(pending, /DISCOVERY_TIMEOUT/);
  t.mock.timers.tick(29000);
  release(['8.8.8.8']);
  await Promise.resolve();
  reply(res);
  t.mock.timers.tick(999);
  res.emit('data', Buffer.from('partial'));
  t.mock.timers.tick(1);
  await rejection;
  assert.equal(requestDestroyed, 1);
  assert.equal(responseDestroyed, 1);
  req.emit('error', new Error('late'));
});

test('an already cancelled signal skips DNS and HTTPS', async t => {
  const never = t.mock.fn();
  const signal = AbortSignal.abort(new Error('private detail'));
  await assert.rejects(fetchBody(OLIMPIA_ENDPOINT, never, never, signal), { message: 'DISCOVERY_ABORTED' });
  assert.equal(never.mock.callCount(), 0);
  assert.equal(getEventListeners(signal, 'abort').length, 0);
});

test('cancellation stops only the request resolver and ignores a late DNS answer', async t => {
  const controller = new AbortController();
  const get = t.mock.fn();
  let release;
  const lookup = t.mock.method(dns.Resolver.prototype, 'resolve4', () => new Promise(done => { release = done; }));
  const cancel = t.mock.method(dns.Resolver.prototype, 'cancel', () => {});
  const pending = fetchBody(OLIMPIA_ENDPOINT, get, undefined, controller.signal);
  controller.abort();
  await assert.rejects(pending, { message: 'DISCOVERY_ABORTED' });
  assert.equal(cancel.mock.callCount(), 1);
  assert.equal(cancel.mock.calls[0].this, lookup.mock.calls[0].this);
  release(['8.8.8.8']);
  await Promise.resolve();
  assert.equal(get.mock.callCount(), 0);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

test('cancellation destroys sockets before headers or in the middle of the body', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const hasHeaders of [false, true]) {
    const controller = new AbortController();
    const req = new EventEmitter();
    const res = new EventEmitter();
    req.destroy = t.mock.fn();
    res.destroy = t.mock.fn();
    res.headers = {};
    res.statusCode = 200;
    let reply;
    const pending = fetchBody(OLIMPIA_ENDPOINT, (_url, _opts, callback) => {
      reply = callback;
      return req;
    }, publicDns, controller.signal);
    await Promise.resolve();
    if (hasHeaders) {
      reply(res);
      res.emit('data', Buffer.from('partial'));
    }
    controller.abort();
    await assert.rejects(pending, { message: 'DISCOVERY_ABORTED' });
    if (!hasHeaders) reply(res);
    req.emit('error', new Error('late'));
    res.emit('error', new Error('late'));
    t.mock.timers.tick(30000);
    assert.equal(req.destroy.mock.callCount(), 1);
    assert.equal(res.destroy.mock.callCount(), 1);
    assert.equal(res.listenerCount('data'), 0);
    assert.equal(req.listenerCount('close'), 0);
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  }
});

test('completed and failed requests detach the abort listener from a shared signal', async () => {
  const { signal } = new AbortController();
  const good = fakeGet({ chunks: [Buffer.from('{}')] });
  assert.equal(await fetchBody(OLIMPIA_ENDPOINT, good, publicDns, signal), '{}');
  assert.equal(getEventListeners(signal, 'abort').length, 0);
  await assert.rejects(fetchBody(OLIMPIA_ENDPOINT, fakeGet({ status: 503 }), publicDns, signal), /DISCOVERY_RESPONSE/);
  assert.equal(getEventListeners(signal, 'abort').length, 0);
});


test('non-success responses retain only a sanitized delay or exact HTTP date', async () => {
  for (const [status, header, retrySeconds, retryAt] of [
    [429, '86401', 86401], [503, '123junk'], [503, 'Wed, 01 Jan 2031 00:00:00 GMT', undefined, '2031-01-01T00:00:00.000Z'],
    [429, '9'.repeat(100), undefined, 'infinity']
  ]) {
    await assert.rejects(simulate({ status, headers: { 'retry-after': header } }), error => {
      assert.equal(error.message, status === 429 ? 'DISCOVERY_RATE_LIMIT' : 'DISCOVERY_RESPONSE');
      assert.equal(error.retrySeconds, retrySeconds);
      assert.equal(error.retryAt, retryAt);
      return true;
    });
  }
});
