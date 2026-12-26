'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { searchUrl, candidateUrl, parseArticles } = require('../src/discovery/gdelt');
test('fixed search endpoint and bounded request', () => {
  const url = searchUrl();
  assert.equal(url.origin, 'https://api.gdeltproject.org');
  assert.equal(url.pathname, '/api/v2/doc/doc');
  assert.equal(url.searchParams.get('mode'), 'artlist');
  assert.equal(url.searchParams.get('format'), 'json');
  assert.equal(url.searchParams.get('maxrecords'), '100');
});
test('candidate links are data, not targets to fetch', () => {
  for (const url of ['http://example.org/x', 'https://user:pass@example.org/x', 'https://127.0.0.1/x', 'https://[::ffff:127.0.0.1]/x', 'https://host.local/x', 'javascript:alert(1)']) assert.equal(candidateUrl(url), null);
  assert.equal(candidateUrl('https://example.org/x?q=1#part'), 'https://example.org/x?q=1');
});
test('deduplicates and retains source title without inventing fields', () => {
  const body = JSON.stringify({ articles: [
    { url: 'https://example.org/a#x', title: '  Edital\nnovo  ', seendate: '20261225T120000Z' },
    { url: 'https://example.org/a', title: 'duplicate' },
    { url: 'http://example.org/b', title: 'insecure' },
    { url: 'https://example.org/c', title: '  ', seendate: 'wrong' }
  ] });
  assert.deepEqual(parseArticles(body), [{ url: 'https://example.org/a', title: 'Edital novo', seen: '20261225T120000Z' }]);
  assert.deepEqual(parseArticles('{"articles":[]}'), []);
});
test('rate limit and malformed or ambiguous responses are not success', () => {
  for (const body of ['Please limit requests', '', '{}', '{"articles":null}']) assert.throws(() => parseArticles(body), /DISCOVERY_RESPONSE/);
});

