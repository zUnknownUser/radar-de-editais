'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { repository } = require('../src/repository');
const { ufCodes } = require('../src/catalog-metadata');

function makeGet(t, repo) {
  const app = createApp({ repo, verify: async () => ({ uid: 'reader' }) });
  t.after(() => app.close());
  return suffix => app.inject({
    method: 'GET', url: '/v1/opportunities' + suffix, headers: { authorization: 'Bearer good' }
  });
}

test('UTF-8 repeated catalog filters reach the same parameterized predicate before paging and counting', async t => {
  const calls = [];
  const options = { boards: ['A & B', 'Fundação, Sul'], ufs: ['BR','SP'], areas: ['Saúde'] };
  const item = {
    id: '11111111-1111-4111-8111-111111111111', board: 'Fundação, Sul', uf: 'SP',
    registrationStart: '2028-01-01', registrationEnd: '2028-01-31', registrationStatus: 'open'
  };
  const get = makeGet(t, repository({
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('array_agg')) return { rows: [options] };
      if (sql.startsWith('SELECT count(*)')) return { rows: [{ count: 42 }] };
      if (sql.includes('FROM sections')) return { rows: [{ ...item, sections: [] }] };
      return { rows: [{ ...item }], rowCount: 1 };
    }
  }));
  const params = new URLSearchParams([
    ['q', '  técnico  '], ['board','Fundação, Sul'], ['board', 'A & B'],
    ['area',' Saúde '], ['uf','BR'], ['uf','SP'], ['registrationStatus','open'], ['deadlineDays','0']
  ]);
  const result = await get('?' + params + '&limit=1&offset=2');
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.json(), { items: [item], nextOffset: null });
  assert.deepEqual((await get('/count?' + params)).json(), { count: 42 });
  assert.deepEqual((await get('/filters')).json(), options);
  assert.deepEqual((await get('/' + item.id)).json(), { ...item, sections: [] });
  const [list, count, filters, detail] = calls;
  assert.deepEqual(count.values, ['técnico', ['Fundação, Sul','A & B'], ['BR','SP'], ['Saúde'], 'open', 0, null]);
  assert.deepEqual(list.values, [...count.values,2,2]);
  assert.ok(list.sql.includes(count.sql.slice(count.sql.indexOf('FROM opportunities'))));
  assert.doesNotMatch(count.sql, /LIMIT|OFFSET|Fundação|técnico/);
  assert.match(list.sql, /o\.status = 'published'[\s\S]+catalog_label\(o\.board\) = ANY\(\$2\)[\s\S]+o\.uf = ANY\(\$3\)[\s\S]+catalog_label\(o\.area\) = ANY\(\$4\)/);
  assert.match(list.sql, /registration_end BETWEEN .*America\/Sao_Paulo.* AND .*America\/Sao_Paulo.* \+ \$6::integer/);
  assert.match(list.sql, /ORDER BY o\.updated_at DESC, o\.id LIMIT \$8 OFFSET \$9$/);
  for (const sql of [list.sql, detail.sql]) {
    assert.match(sql, /o\.registration_start, 'YYYY-MM-DD'\) AS "registrationStart"/);
    assert.match(sql, /o\.registration_end, 'YYYY-MM-DD'\) AS "registrationEnd"/);
    assert.match(sql, /IS NOT NULL AND o\.registration_end IS NOT NULL THEN 'open'/);
    assert.match(sql, /ELSE 'unknown'\s+END AS "registrationStatus"/);
  }
  assert.equal(calls.length, 4, 'detail uses a single statement');
  assert.match(detail.sql, /FROM topics .*ORDER BY s.position/s);
  assert.match(filters.sql, /WHERE status = 'published'/);
  for (const key of ['uf','board','area']) assert.ok(filters.sql.includes('DISTINCT ' + key + ' ORDER BY ' + key));
});

test('list and count reject unknown, repeated scalar, blank, invalid and oversized filters before querying', async t => {
  let queries = 0;
  const get = makeGet(t, repository({ query() { queries++; throw Error('unexpected query'); } }));
  for (const invalid of [
    'id=', 'id=abc', Array(101).fill('id=11111111-1111-4111-8111-111111111111').join('&'),
    'uf=', 'uf=XX', 'uf=sp', 'uf=SP,MG', 'uf=AC&uf=ZZ', Array(29).fill('uf=SP').join('&'),
    'q=%00', 'q=x&q=y', 'q=' + 'a'.repeat(101), 'board=%00', 'board=%20', 'area=', 'area=A&area=%20',
    'board=' + 'a'.repeat(201), 'area=' + 'a'.repeat(201), Array(6).fill('board=B').join('&'),
    Array(6).fill('area=A').join('&'), 'registrationStatus=other', 'registrationStatus=open&registrationStatus=closed',
    'deadlineDays=7&deadlineDays=15', 'deadlineDays=', 'deadlineDays=1', 'deadlineDays=07', 'registrationStart=2027-05-21'
  ]) {
    for (const prefix of ['?', '/count?']) {
      const response = await get(prefix + invalid);
      assert.equal(response.statusCode, 400, prefix + invalid);
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.deepEqual(response.json(), { error: 'invalid_request' });
    }
  }
  for (const suffix of ['/count?offset=0','/count?limit=20','/filters?area=ABC']) {
    assert.equal((await get(suffix)).statusCode, 400);
  }
  assert.equal(queries, 0);
});

test('limits are inclusive, one value becomes an array, all deadline windows and statuses are supported', async t => {
  const calls = [];
  const get = makeGet(t, { count(q, filters) { calls.push(filters); return 1; } });
  assert.equal(new Set(ufCodes).size, 28);
  const params = new URLSearchParams();
  for (const uf of ufCodes) params.append('uf', uf);
  for (const key of ['area', 'board']) for (let n=0; n<5; n++) params.append(key, 'á'.repeat(199) + n);
  assert.equal((await get('/count?' + params)).statusCode, 200);
  assert.deepEqual(calls[0].uf, ufCodes);
  assert.equal(calls[0].area.length, 5);
  assert.equal(calls[0].board.length, 5);
  for (const [status, days] of [['open', 0],['upcoming', 7],['closed', 15],['unknown', 30]]) {
    const response = await get('/count?uf=BR&registrationStatus=' + status + '&deadlineDays=' + days);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(calls.at(-1), { uf: ['BR'], registrationStatus: status, deadlineDays: days });
  }
});

test('legacy opportunity omits unavailable editorial metadata on list and detail', async () => {
  const row = { id:'old', board:null, uf:null, registrationStart:null, registrationEnd:null, registrationStatus:'unknown' };
  const repo = repository({ async query(sql) {
    return { rows: sql.includes('FROM sections') ? [{ ...row, sections: [] }] : [{ ...row }], rowCount: 1 };
  } });
  const legacy = { id: 'old', registrationStatus: 'unknown' };
  assert.deepEqual(await repo.list('',20,0), [legacy]);
  assert.deepEqual(await repo.detail('old'), { ...legacy, sections: [] });
});

test('catalog list and count use the same phrase syntax for typographic quotes', async () => {
  const queries = [];
  const repo = repository({ async query(sql, values) {
    queries.push(values[0]);
    return { rows: [{ count: 0 }] };
  } });
  await repo.list('“Analista técnico” -estágio', 20, 0);
  await repo.count('“Analista técnico” -estágio');
  assert.deepEqual(queries, ['"Analista técnico" -estágio', '"Analista técnico" -estágio']);
});
