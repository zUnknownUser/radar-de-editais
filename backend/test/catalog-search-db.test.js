'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { repository } = require('../src/repository');
const { createApp } = require('../src/app');

const url = process.env.TEST_DATABASE_URL;
test('combined filters use published metadata before pagination with matching result counts', { skip: !url }, async () => {
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = await pool.connect();
  const app = createApp({ repo: repository(db), verify: async () => ({ uid: 'filter-test' }) });
  const ref = randomUUID();
  const area = 'Saúde ' + ref, another = 'Tecnologia ' + ref;
  const board = 'Banca + A, ' + ref, otherBoard = 'Banca B ' + ref;
  async function request(path, query = []) {
    const result = await app.inject({
      url: '/v1/opportunities' + path + '?' + new URLSearchParams(query),
      headers: { authorization: 'Bearer test' }
    });
    assert.equal(result.statusCode, 200, result.payload);
    return result.json();
  }
  try {
    await db.query('BEGIN');
    const source = (await db.query(
      "INSERT INTO source_documents(url,sha256,page_count) VALUES ($1,$2,1) RETURNING id",
      ['https://example.test/' + ref, '1'.repeat(64)]
    )).rows[0].id;
    async function add(name, field, organizer, uf, start, end, publish = true) {
      const id = (await db.query(
        "WITH clock AS (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date AS today) " +
        "INSERT INTO opportunities(title,organization,area,source_id,source_page,board,uf,registration_start,registration_end) " +
        "SELECT $1,'Teste',$2,$3,1,$4,$5,today + $6::int,today + $7::int FROM clock RETURNING id",
        [name, field, source, organizer, uf, start, end]
      )).rows[0].id;
      if (!publish) return id;
      const section = (await db.query(
        "INSERT INTO sections(opportunity_id,title,position) VALUES ($1,'Disciplina',0) RETURNING id", [id]
      )).rows[0].id;
      await db.query("INSERT INTO topics(section_id,title,position,page_start,page_end) VALUES ($1,'Tópico',0,1,1)", [section]);
      await db.query("UPDATE opportunities SET status='reviewed',reviewed_at=now(),reviewed_by='test' WHERE id=$1", [id]);
      await db.query("UPDATE opportunities SET status='published' WHERE id=$1", [id]);
      return id;
    }
    const today = await add('Analista', area, board, 'SP', 0, 0);
    const week = await add('Analista', another, otherBoard, 'DF', -1, 7);
    await add('Técnico', area, board, 'SP', -1, 8);
    await add('Analista', area, board, 'DF', 1, 15);
    await add('Analista', area, board, 'BR', null, -1);
    await add('Analista', area, null, null, null, null);
    await add('Analista', area, board, 'SP', null, 30);
    const unpublished = await add('Analista', area, ref, 'SP', 0, 7, false);
    const legacy = await add('Arquivista', '  Especial ' + ref + '\t', board, 'SP', 0, 7);
    const oversized = 'x'.repeat(201) + ref;
    await add('Auditor', oversized, board, 'SP', 0, 7);
    const batch = Array.from({ length: 99 }, () => ['id', randomUUID()]);
    const fullBatch = await request('', [...batch, ['id',today], ['limit',100]]);
    assert.deepEqual(fullBatch.items.map(i => i.id), [today]);
    assert.equal(fullBatch.nextOffset, null);
    const selected = [['id', today], ['id', week], ['id', unpublished]];
    assert.equal((await request('/count', selected)).count, 2);
    assert.deepEqual((await request('', [...selected, ['uf','SP']])).items.map(i => i.id), [today]);
    assert.equal((await request('', [['id',unpublished]])).items.length, 0);
    assert.equal((await request('/count', [['q','saude'], ['id', today]])).count, 1);
    for (const q of ['Arqui', 'ARQUI', 'arqui espe', 'Arquivista', '“Arquivista”']) {
      assert.equal((await request('/count', [['q',q], ['id',legacy]])).count, 1, q);
    }
    assert.equal((await request('/count', [['q','analista -saude'], ['id',today]])).count, 0);
    assert.equal((await request('/count', [['q','arqui -especial'], ['id',legacy]])).count, 0);
    assert.equal((await request('/count', [['q','+-:*()'], ['id',legacy]])).count, 0);
    assert.equal((await request('/count', [['q','saú'], ['id',today]])).count, 1);
    await repository(db).ready();

    const options = await request('/filters');
    assert.ok(!options.areas.includes(oversized));
    const normalized = 'Especial ' + ref;
    assert.ok(options.areas.includes(normalized));
    assert.deepEqual((await request('', [['area',normalized]])).items.map(i => i.id), [legacy]);
    assert.ok(options.areas.includes(area) && options.areas.includes(another));
    assert.ok(options.ufs.includes('BR') && options.ufs.includes('SP'));
    assert.ok(options.boards.includes(board) && !options.boards.includes(ref));
    const areas = [['area', area], ['area', another]];
    const criteria = [...areas, ['board', board], ['board', otherBoard], ['uf', 'DF'], ['uf', 'SP'],
      ['registrationStatus', 'open'], ['deadlineDays', '7'], ['q', 'Analista']];
    assert.equal((await request('/count', criteria)).count, 2);
    const first = await request('', [...criteria, ['limit', 1]]);
    const second = await request('', [...criteria, ['limit', 1], ['offset', first.nextOffset]]);
    assert.equal(second.nextOffset, null);
    assert.deepEqual(new Set([...first.items, ...second.items].map(item => item.id)), new Set([today, week]));
    const detail = await request('/' + today);
    assert.equal(detail.board, board);
    assert.equal(detail.sections[0].topics[0].title, 'Tópico');

    const favorite = { method: 'PUT', url: '/v1/me/favorites/' + today, headers: { authorization: 'Bearer test' } };
    const initial = await app.inject({ ...favorite, payload: { value: true, expectedVersion: 0 } });
    assert.equal(initial.statusCode, 200);
    const invalid = await app.inject({ ...favorite, payload: { value: null, expectedVersion: 1 } });
    assert.equal(invalid.statusCode, 400);
    const stored = (await repository(db).state('favorites', 'filter-test', 10, 0))[0];
    assert.equal(stored.value, true);
    assert.equal(stored.version, 1);
    assert.equal(detail.registrationStatus, 'open');
    assert.match(detail.registrationEnd, /^\d{4}-\d{2}-\d{2}$/);
    for (const [status, count] of [['open', 3], ['closed', 1], ['unknown', 2], ['upcoming', 1]]) {
      assert.equal((await request('/count', [...areas, ['registrationStatus', status]])).count, count);
    }
    for (const [days, count] of [[0, 1], [7, 2], [15, 4], [30, 5]]) {
      const params = [...areas, ['deadlineDays', days]];
      assert.equal((await request('/count', params)).count, count);
      assert.equal((await request('', params)).items.length, count);
    }
    assert.equal((await request('/count', [...areas, ['uf', 'BR'], ['registrationStatus', 'open']])).count, 0);
    assert.equal((await request('/count', [...areas, ['q', 'Inexistente']])).count, 0);
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await app.close();
    await pool.end();
  }
});
