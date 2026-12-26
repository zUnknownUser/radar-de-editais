'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { assertAllowed } = require('../src/discovery/official/robots');

const host = 'https://www.gov.br';
const blocked = (rules, path) => assert.throws(() => assertAllowed(rules, host + path), { message: 'DISCOVERY_ROBOTS' });

test('robots rules distinguish portals, wildcards, exact suffixes and comments', () => {
  const rules = [
    '\uFEFFSitemap: https://www.gov.br/sitemap.xml.gz',
    '# comments',
    'User-agent: Yandex', 'Disallow: /',
    'User-Agent: *', 'Disallow: /mre/*@@download/file$', 'Disallow: /ebserh/*.pdf$',
    'Disallow: /economia/pt-br/internet/*', 'Disallow: /*sendto_form$ # sharing'
  ].join('\r\n');
  assert.equal(assertAllowed(rules, host + '/receitafederal/edital.pdf/@@download/file'), 0);
  assert.equal(assertAllowed(rules, host + '/ebserh/edital.pdf/view'), 0);
  for (const path of ['/mre/x/@@download/file', '/mre/x/%40%40download/file',
    '/mre/@@download/file', '/ebserh/edital.pdf', '/economia/pt-br/internet/',
    '/sendto_form', '/area/test/sendto_form']) blocked(rules, path);
});

test('specific groups combine, longest rule wins, identical rules allow and delays never round down', () => {
  const rules = [
    'User-agent: *', 'Disallow: /',
    'User-agent: Other', 'USER-AGENT: RadarDeEditais', 'Disallow: /a', 'Allow: /a/public',
    'Crawl-delay: 1.01',
    'User-agent: radardeeditais/1.0', 'Crawl-Delay: 2.0001', 'Disallow: /a/public/private',
    'Disallow: /other', 'Allow: /other'
  ].join('\n');
  assert.equal(assertAllowed(rules, host + '/a/public/edital.pdf'), 2001);
  assert.equal(assertAllowed(rules, host + '/other'), 2001);
  blocked(rules, '/a/edital.pdf');
  blocked(rules, '/a/public/private/edital.pdf');
  assert.equal(assertAllowed('User-agent: *\nDisallow:', host + '/x'), 0);
  assert.equal(assertAllowed('User-agent: AnotherBot\nDisallow: /', host + '/x'), 0);
});

test('pattern fragments are literal, ordered and case-sensitive even for encoded paths', () => {
  const rules = 'User-agent: *\nDisallow: /a+b/*x*z$\nDisallow: /ação\nDisallow: /%7efoo';
  blocked(rules, '/a+b/abcxdefz');
  blocked(rules, '/a+b/xz');
  blocked(rules, '/a%C3%A7%C3%A3o');
  blocked(rules, '/~foo');
  for (const path of ['/a+b/zx', '/a+b/XZ', '/ab/xz', '/a+b/xz/']) {
    assert.equal(assertAllowed(rules, host + path), 0);
  }
});

test('unreadable or unsupported robots policies and ambiguous target URLs fail closed', () => {
  for (const rules of [undefined, null, '', '# only', 'Sitemap: https://www.gov.br/maps', '<html>Unavailable</html>',
    'Disallow: /', 'User-agent: *', 'User-agent: *\nDisallow /', 'User-agent: *\nDisallow: /bad%',
    'User-agent: *\nRequest-rate: 1/10', 'User-agent: *\nCrawl-delay: -1', 'User-agent: *\nCrawl-delay: 999999999',
    'User-agent: *\nDisallow: /\u0000x', 'User-agent: *\nDisallow: /\ufffd', 'User-agent: *\nDisallow: /a b',
    'User-agent: *\nDisallow: /\n#' + 'a'.repeat(512 * 1024)]) blocked(rules, '/edital');
  for (const url of ['http://www.gov.br/test', '/test', host + '/a/../b', host + '/x?ignored', host + '/x#test']) {
    assert.throws(() => assertAllowed('User-agent: *\nAllow: /', url), /DISCOVERY_ROBOTS/);
  }
});
