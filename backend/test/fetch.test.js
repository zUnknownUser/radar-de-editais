'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns/promises');
const https = require('node:https');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { sourceUrl, publicV4, fetchPdf } = require('../src/ingestion/fetch');
const { MAX_BYTES } = require('../src/ingestion/archive');
test('source is explicit HTTPS host and rejects non-public addresses', () => {
  assert.equal(sourceUrl('https://example.org/file.pdf', 'example.org').hostname, 'example.org');
  for (const url of ['http://example.org/a', 'https://user@example.org/a', 'https://example.org/a?token=x', 'https://example.org/a#x', 'https://example.org:8443/a', 'https://127.0.0.1/a', 'https://evil.example.org/a']) {
    assert.throws(() => sourceUrl(url, 'example.org'));
  }
  for (const ip of ['127.0.0.1','10.0.0.1','100.64.0.1','169.254.169.254','172.31.0.1','192.168.1.1','198.51.100.1','203.0.113.3','::1']) assert.equal(publicV4(ip), false, ip);
  assert.equal(publicV4('8.8.8.8'), true);
});
test('fetch pins public DNS, bounds responses and refuses redirects', async () => {
  const oldResolve = dns.resolve4, oldGet = https.get;
  let calls = 0;
  try {
    dns.resolve4 = async () => ['127.0.0.1'];
    https.get = () => { calls++; throw new Error('unexpected network'); };
    await assert.rejects(fetchPdf('https://example.org/a.pdf', 'example.org'), /SOURCE_ADDRESS/);
    assert.equal(calls, 0);
    dns.resolve4 = async () => ['8.8.8.8'];
    const simulate = (status, headers, body) => {
      https.get = (url, opts, callback) => {
        calls++;
        assert.equal(url.hostname, 'example.org');
        opts.lookup(url.hostname, {}, (err, ip, family) => { assert.ifError(err); assert.equal(ip, '8.8.8.8'); assert.equal(family, 4); });
        const req = new EventEmitter(); req.destroy = () => {};
        setImmediate(() => {
          const res = new PassThrough(); res.statusCode = status; res.headers = headers;
          callback(res); if (!res.destroyed) res.end(body);
        });
        return req;
      };
    };
    const pdf = Buffer.from('%PDF-test');
    simulate(200, {}, pdf);
    assert.deepEqual(await fetchPdf('https://example.org/a.pdf', 'example.org'), pdf);
    simulate(302, { location: 'https://other.test/a.pdf' }, pdf);
    await assert.rejects(fetchPdf('https://example.org/a.pdf', 'example.org'), /SOURCE_RESPONSE/);
    simulate(200, { 'content-encoding': 'gzip' }, pdf);
    await assert.rejects(fetchPdf('https://example.org/a.pdf', 'example.org'), /SOURCE_RESPONSE/);
    simulate(200, {}, Buffer.from('<html>'));
    await assert.rejects(fetchPdf('https://example.org/a.pdf', 'example.org'), /NOT_PDF/);
    simulate(200, {}, Buffer.alloc(MAX_BYTES + 1));
    await assert.rejects(fetchPdf('https://example.org/a.pdf', 'example.org'), /PDF_SIZE/);
  } finally { dns.resolve4 = oldResolve; https.get = oldGet; }
});
