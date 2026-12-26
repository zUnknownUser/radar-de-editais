'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { normalize, createDraft, inspectDraft, updateMetadata } = require('../src/editorial/editorial');

const input = {
  title: 'Analista', organization: 'Órgão fictício', area: 'Área de teste', sourcePage: 1,
  sections: [{ title: 'Disciplina', topics: [{ title: 'Assunto', pageStart: 1, pageEnd: 1 }] }]
};
const fields = { board: 'Banca fictícia', uf: 'BR', registrationStart: '2028-02-29', registrationEnd: '2028-03-10' };
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');

test('editorial input validates civil dates, optional fields and canonical metadata order', () => {
  assert.deepEqual(normalize(input), input);
  assert.deepEqual(normalize({ ...input, uf: null, board: null }), input);
  assert.equal(digest(normalize({ ...input, registrationEnd: fields.registrationEnd, ...fields, board: ' Banca fictícia ' })),
    digest({ ...input, ...fields }));
  assert.equal(normalize({ ...input, uf: 'DF', registrationEnd: '2028-02-29' }).registrationStart, undefined);
  assert.doesNotThrow(() => normalize({ ...input, ...fields, registrationEnd: fields.registrationStart }));
  for (const board of ['', '   ', 1, ['abc'], 'a'.repeat(201), 'a\0b']) {
    assert.throws(() => normalize({ ...input, board }), /INVALID_TEXT/);
  }
  for (const uf of ['XX','br','sp','', 'RJ,SP', ['SP']]) {
    assert.throws(() => normalize({ ...input, uf }), /INVALID_UF/);
  }
  for (const registrationEnd of ['2027-02-29','0000-01-01','2027-04-31','2027-01-01T00:00Z','2027-1-1','',3]) {
    assert.throws(() => normalize({ ...input, registrationEnd }), /INVALID_REGISTRATION_DATE/);
  }
  assert.throws(() => normalize({ ...input, ...fields, registrationEnd: '2028-02-28' }), /INVALID_REGISTRATION_RANGE/);
  assert.throws(() => normalize({ ...input, registrationStatus: 'open' }), /INVALID_FIELDS/);
});

function fixture() {
  const legacy = {
    title: input.title, organization: input.organization, area: input.area, source_page: 1,
    url: 'https://example.test/a.pdf', sha256: '0'.repeat(64), page_count: 1, collected_at: '2026-01-01',
    run_id: 'run', editor_key: 'key',
    sections: [{ position: 0, title: 'Disciplina', topic_count: 1 }],
    topics: [{ section_position: 0, section_title: 'Disciplina', topic_position: 0, title: 'Assunto', page_start: 1, page_end: 1 }],
    pages: [{ page_number: 1, text_content: 'Texto', has_text: true }]
  };
  const item = { ...legacy, id: 'id', status: 'draft', board: null, uf: null, registrationStart: null, registrationEnd: null };
  const calls = [];
  const db = {
    release() {},
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT r.source_id')) return { rows: [{ status:'complete', source_id:'src', page_count:1 }] };
      if (sql.startsWith('SELECT payload_sha256')) return { rows: [] };
      if (sql.startsWith('INSERT INTO')) return { rows: [{ id:'id' }] };
      if (sql.startsWith('SELECT o.id')) return { rows: [item] };
      if (sql.startsWith('SELECT s.position') && sql.includes('topic_count')) return { rows: legacy.sections };
      if (sql.startsWith('SELECT s.position')) return { rows: legacy.topics };
      if (sql.startsWith('SELECT page_number')) return { rows: legacy.pages };
      if (sql.startsWith('UPDATE opportunities')) {
        [item.board, item.uf, item.registrationStart, item.registrationEnd] = params;
        return { rowCount: 1 };
      }
      if (!['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) throw Error('unexpected query: ' + sql);
    }
  };
  return { legacy, item, calls, pool: { connect: async () => db } };
}

test('draft stores normalized metadata and legacy imports keep the previous payload hash', async () => {
  for (const metadata of [{}, fields]) {
    const { calls, pool } = fixture();
    await createDraft(pool,'run','key',{ ...input, ...metadata });
    const insert = calls.find(c => c.sql.startsWith('INSERT INTO opportunities'));
    assert.deepEqual(insert.params.slice(5, 9), [metadata.board, metadata.uf, metadata.registrationStart, metadata.registrationEnd]);
    assert.deepEqual(insert.params.slice(9), Array(6).fill(undefined));
    const imported = calls.find(c => c.sql.startsWith('INSERT INTO editorial_imports'));
    assert.equal(imported.params[2], digest({ ...input, ...metadata }));
  }
});

test('historical digest is stable and draft metadata patches use the latest locked snapshot', async () => {
  const { legacy, pool, calls, item } = fixture();
  const old = await inspectDraft(pool, 'id');
  assert.deepEqual(old.content, legacy);
  assert.equal(old.digest, digest(legacy));
  const update = (patch, hash = old.digest) => updateMetadata(pool, 'id', hash, patch);
  await assert.rejects(update({}), /INVALID_FIELDS/);
  await assert.rejects(update({ status: 'published' }), /INVALID_FIELDS/);
  await assert.rejects(update(fields, ''), /DIGEST_REQUIRED/);
  const changed = await update(fields);
  assert.deepEqual(changed.metadata, fields);
  assert.equal(changed.digest, digest({ ...legacy, ...fields }));
  await assert.rejects(update({ board: 'Outra' }), /CONTENT_CONFLICT/);
  await assert.rejects(update({ registrationEnd: '2028-02-01' }, changed.digest), /INVALID_REGISTRATION_RANGE/);
  assert.equal(calls.at(-1).sql, 'ROLLBACK');
  const partial = await update({ uf: null }, changed.digest);
  assert.deepEqual(partial.metadata, {
    board: fields.board, registrationStart: fields.registrationStart, registrationEnd: fields.registrationEnd
  });
  for (const status of ['reviewed', 'published']) {
    item.status = status;
    await assert.rejects(update({ uf: 'SP' }, partial.digest), /STATUS_CONFLICT/);
  }
  assert.equal(calls.filter(c => c.sql.startsWith('UPDATE')).length, 2);
});
