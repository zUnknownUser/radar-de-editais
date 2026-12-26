'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { migrate, serializeWorkers, makeDue } = require('./fixtures/discovery-postgres');
const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');
const { parseSnapshot } = require('../src/discovery/olimpia');
const { runOnce } = require('../src/discovery/worker');
const url = process.env.TEST_DATABASE_URL;

test('batch persistence preserves payloads, deduplicates and rolls back', { skip: !url }, async () => {
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = await pool.connect();
  const schema = 'discovery_batch_' + randomBytes(12).toString('hex');
  let created = false;
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await db.query(`SET search_path TO "${schema}"`);
    await serializeWorkers(db);
    await migrate(db);
    const rows = parseSnapshot(JSON.stringify([
      { titulo: 'Concurso A', descricao: "Aão & 'prova'", valor: 0 },
      { titulo: 'Concurso B', descricao: null, ativo: false },
      { titulo: 'Concurso C', numero: 42, descricao: 'linha\nseguinte' },
      { titulo: 'Concurso A', descricao: "Aão & 'prova'", valor: 0 }
    ]));
    assert.equal(rows.length, 3);
    assert.deepEqual(await runOnce(db, async () => rows), { status: 'ok', count: 3 });
    await makeDue(db);
    await runOnce(db, async () => rows);
    const saved = await db.query('SELECT fingerprint, payload FROM discovery_candidates');
    assert.equal(saved.rowCount, 3);
    for (const row of rows) {
      const match = saved.rows.find(x => x.fingerprint === row.fingerprint);
      assert.ok(match);
      assert.deepEqual(match.payload, row.payload);
    }
    const extra = parseSnapshot('[{"titulo":"Novo"}]')[0];
    await makeDue(db);
    await assert.rejects(runOnce(db, async () => [extra, { fingerprint: 'invalid', payload: {} }]));
    const after = await db.query('SELECT fingerprint FROM discovery_candidates');
    assert.equal(after.rowCount, 3);
    assert.ok(!after.rows.some(x => x.fingerprint === extra.fingerprint));
  } finally {
    if (created) {
      await db.query('SET search_path TO public');
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    }
    db.release(true);
    await pool.end();
  }
});

