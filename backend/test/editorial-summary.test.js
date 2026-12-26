'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize } = require('../src/editorial/editorial');
const { repository } = require('../src/repository');

const base = {
  title: 'Exemplo', organization: 'Órgão fictício', area: 'Saúde', sourcePage: 1,
  sections: [{ title: 'Disciplina', topics: [{ title: 'Tópico', pageStart: 1, pageEnd: 1 }] }]
};
const role = { value: 'Técnico', page: 2 };
const salary = { value: 'R$ 30,00 por hora, até 20 horas semanais', page: 3 };
const examDate = { value: '2028-02-29', page: 4 };

test('optional evidence fields have a stable order and preserve compensation conditions', () => {
  assert.equal(JSON.stringify(normalize(base)), JSON.stringify(base));
  assert.equal(JSON.stringify(normalize({ ...base, summary: { examDate, salary, role: { page: 2, value: ' Técnico ' } } })),
    JSON.stringify({ ...base, summary: { role, salary, examDate } }));
  for (const summary of [{ role }, { salary }, { examDate }]) {
    assert.deepEqual(normalize({ ...base, summary }), { ...base, summary });
  }
});

test('summary rejects unknown fields, missing evidence, invalid civil dates and unbounded labels', () => {
  const parse = summary => normalize({ ...base, summary });
  for (const bad of [null, {}, [], { role: null }, { role: 'Técnico' }, { salary: [salary] },
    { subjects: [] }, { role: { ...role, url: 'https://example.test' } }]) {
    assert.throws(() => parse(bad), /INVALID_FIELDS/);
  }
  for (const page of [undefined, null, 0, '1', 1.25, 2001]) {
    assert.throws(() => parse({ salary: { ...salary, page } }), /INVALID_PAGE/);
  }
  for (const value of ['0000-10-01', '2027-02-29', '2028-04-31', '2028-02-29T00:00Z', '2028-2-1', 20280101]) {
    assert.throws(() => parse({ examDate: { value, page: 2 } }), /INVALID_EXAM_DATE/);
  }
  for (const value of [42, undefined, null, '', ' ', 'a\0b', 'a\nb', '\ud800', 'x'.repeat(501)]) {
    assert.throws(() => parse({ salary: { value, page: 2 } }), /INVALID_TEXT/);
  }
  assert.throws(() => parse({ role: { value: 'a'.repeat(201), page: 1 } }), /INVALID_TEXT/);
});

test('detail projects only available summary values while readiness verifies every column', async () => {
  const columns = { role_title: null, role_page: null, salary_text: salary.value, salary_page: 3, exam_date: null, exam_date_page: null };
  const calls = [];
  const repo = repository({ async query(sql) {
    calls.push(sql.text || sql);
    return { rows: [{ id: 'item', ...columns }] };
  } });
  await repo.ready();
  assert.deepEqual(await repo.detail('item'), { id: 'item', summary: { salary } });
  for (const sql of calls) for (const key of Object.keys(columns)) assert.ok(sql.includes('o.' + key));
  columns.salary_text = columns.salary_page = null;
  assert.deepEqual(await repo.detail('item'), { id: 'item' });
});
