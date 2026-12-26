'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { fetchResource } = require('../src/discovery/fetch-body');

const robots = 'https://www.gov.br/robots.txt';
const ufopaRobots = 'https://concursos.ufopa.edu.br/robots.txt';
const page = 'https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/concursos-publicos/concurso-publico-2026';
const pdf = 'https://concursos.ufopa.edu.br/concursos/publicacoes/1/download/';
const sample = Buffer.from('%PDF-1.7\n%\xff\xee\xf0\xea\n1 0 obj\nendobj\n%%EOF\r\n', 'latin1');

function transport({ type, status = 200, headers = {}, bytes = sample, complete = true, addresses = ['8.8.8.8'] } = {}) {
  const calls = [];
  const req = new EventEmitter(), res = new EventEmitter();
  req.destroy = () => { req.destroyed = true; };
  res.destroy = () => { res.destroyed = true; };
  res.statusCode = status;
  res.headers = { 'content-type': type, ...headers };
  res.complete = complete;
  const resolve4 = async host => { calls.push(host); return addresses; };
  const get = (target, options, listener) => {
    calls.push({ target, options });
    process.nextTick(() => {
      listener(res);
      if (res.destroyed) return;
      res.emit('data', bytes.subarray(0, 3));
      res.emit('data', bytes.subarray(3));
      res.emit('end');
    });
    return req;
  };
  return { calls, req, res, resolve4, get };
}

test('only the approved resource type and exact URLs reach public IPv4 DNS and HTTPS', async () => {
  const denied = transport({ type: 'application/pdf' });
  for (const [url, kind] of [
    ['http://concursos.ufopa.edu.br/concursos/publicacoes/1/download/', 'pdf'],
    ['https://example.org/robots.txt', 'robots'], [pdf + '?q=1', 'pdf'], [pdf + '#fragment', 'pdf'],
    [pdf, 'html'], [page, 'pdf'], [robots, 'html'], [page, 'json'], [null, 'pdf'], [pdf, '__proto__']
  ]) await assert.rejects(fetchResource(url, kind, denied), /DISCOVERY_CONFIG/);
  assert.deepEqual(denied.calls, []);
  const mixed = transport({ type: 'application/pdf', addresses: ['8.8.8.8', '169.254.169.254'] });
  await assert.rejects(fetchResource(pdf, 'pdf', mixed), /DISCOVERY_NETWORK/);
  assert.deepEqual(mixed.calls, ['concursos.ufopa.edu.br']);
  const ok = transport({ type: 'application/pdf', headers: { 'content-length': String(sample.length) } });
  assert.deepEqual(await fetchResource(pdf, 'pdf', ok), sample);
  const [host, { target, options }] = ok.calls;
  assert.equal(target.href, pdf);
  assert.equal(host, target.hostname);
  assert.equal(options.servername, host);
  assert.equal(options.agent, false);
  assert.equal(options.rejectUnauthorized, true);
  assert.equal(options.headers.Accept, 'application/pdf');
  assert.equal(options.headers['Accept-Encoding'], 'identity');
  options.lookup(host, {}, (error, ip, family) => {
    assert.equal(error, null);
    assert.equal(ip, '8.8.8.8');
    assert.equal(family, 4);
  });
});

test('a missing robots document is explicit only for the reviewed UFOPA 404', async () => {
  const absent = transport({ status: 404, type: 'text/html' });
  assert.equal(await fetchResource(ufopaRobots, 'robots', absent), null);
  assert.equal(absent.res.destroyed, true);
  for (const status of [301, 302, 403, 410, 500, 503]) {
    const mock = transport({ status, type: 'text/html', headers: { location: page } });
    await assert.rejects(fetchResource(ufopaRobots, 'robots', mock), /DISCOVERY_RESPONSE/);
    assert.equal(mock.calls.length, 2);
  }
  await assert.rejects(fetchResource(ufopaRobots, 'robots', transport({
    status: 429, headers: { 'retry-after': '7200' }
  })), { message: 'DISCOVERY_RATE_LIMIT', retrySeconds: 7200 });
  await assert.rejects(fetchResource(robots, 'robots', transport({ status: 404 })), /DISCOVERY_RESPONSE/);
  await assert.rejects(fetchResource(pdf, 'pdf', transport({ status: 404 })), /DISCOVERY_RESPONSE/);
  await assert.rejects(fetchResource(ufopaRobots, 'robots', transport({ type: 'text/html' })), /DISCOVERY_RESPONSE/);
});

test('text resources preserve bytes and require matching MIME and well-formed UTF-8', async () => {
  for (const [url, kind, mime] of [[robots, 'robots', 'text/plain'], [page, 'html', 'text/html']]) {
    const bytes = Buffer.from('\uFEFFação');
    const mock = transport({ bytes, type: mime + ';charset="UTF-8"' });
    assert.deepEqual(await fetchResource(url, kind, mock), bytes);
    assert.equal(mock.calls[1].options.headers.Accept, mime);
    for (const type of [undefined, 'text/xml', mime + '; charset=ISO-8859-1', mime + ', text/html']) {
      await assert.rejects(fetchResource(url, kind, transport({ type, bytes })), /DISCOVERY_RESPONSE/);
    }
    await assert.rejects(fetchResource(url, kind, transport({ type: mime, bytes: Buffer.from([0xff]) })), /DISCOVERY_RESPONSE/);
  }
});

test('PDF MIME, binary header, EOF marker, no compression and completion are checked', async () => {
  for (const config of [
    { type: 'application/octet-stream' }, { type: 'text/html' }, { headers: { 'content-encoding': 'gzip' } },
    { headers: { 'content-range': 'bytes 0-5/12' } },
    { bytes: Buffer.from('<html>Error</html>') }, { bytes: Buffer.from('%PDF-1.7\nbad') },
    { bytes: Buffer.from('%PDF-1.7\n%%EOF\njunk') }, { bytes: Buffer.from('%PDF-9.7\n%%EOF\n') },
    { bytes: Buffer.from('\xa5PDF-1.7\n%%EOF\n', 'latin1') }, { headers: { 'content-length': '5' } }
  ]) {
    await assert.rejects(fetchResource(pdf, 'pdf', transport({ type: 'application/pdf', ...config })), /DISCOVERY_RESPONSE/);
  }
  const duplicate = transport({ type: 'application/pdf' });
  duplicate.res.headersDistinct = { 'content-type': ['application/pdf', 'text/html'] };
  await assert.rejects(fetchResource(pdf, 'pdf', duplicate), /DISCOVERY_RESPONSE/);
  await assert.rejects(fetchResource(pdf, 'pdf', transport({ type: 'application/pdf', complete: false })), /DISCOVERY_NETWORK/);
});

test('resource-specific limits cover declared and streamed bytes', async () => {
  for (const [url, kind, type, limit] of [
    [robots, 'robots', 'text/plain', 512 * 1024],
    [page, 'html', 'text/html', 2 * 1024 * 1024],
    [pdf, 'pdf', 'application/pdf', 20 * 1024 * 1024]
  ]) {
    await assert.rejects(fetchResource(url, kind, transport({ type,
      headers: { 'content-length': String(limit + 1) } })), /DISCOVERY_RESPONSE/);
    const overflow = transport({ type, bytes: Buffer.alloc(limit + 1) });
    await assert.rejects(fetchResource(url, kind, overflow), /DISCOVERY_SIZE/);
    assert.equal(overflow.req.destroyed, true);
    assert.equal(overflow.res.destroyed, true);
  }
});

test('official downloads can abort during resolution without attempting HTTPS', async () => {
  const controller = new AbortController();
  const mock = transport({ type: 'application/pdf' });
  const pending = fetchResource(pdf, 'pdf', { ...mock, signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, /DISCOVERY_ABORTED/);
  assert.deepEqual(mock.calls, [new URL(pdf).hostname]);
});

test('remaining batch budget constrains the streamed resource before the full PDF arrives', async () => {
  const mock = transport({ type: 'application/pdf' });
  await assert.rejects(fetchResource(pdf, 'pdf', { ...mock, remaining: 0 }), /DISCOVERY_SIZE/);
  assert.equal(mock.calls.length, 0);
  await assert.rejects(fetchResource(pdf, 'pdf', { ...mock, remaining: 5 }), /DISCOVERY_SIZE/);
  assert.equal(mock.res.destroyed, true);
});
