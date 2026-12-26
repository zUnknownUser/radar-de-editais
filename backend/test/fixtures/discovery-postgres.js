'use strict';
const { randomBytes } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Pool } = require('pg');
const { SOURCE } = require('../../src/discovery/olimpia');

async function migrate(db, first = 1, last = Infinity) {
  const dir = join(__dirname, '../../migrations');
  for (const file of readdirSync(dir).filter(f => /^\d+.*\.sql$/.test(f)).sort()) {
    const number = parseInt(file, 10);
    if (number >= first && number <= last) await db.query(readFileSync(join(dir, file), 'utf8'));
  }
}

// Worker locks are per database, not per schema. Serialize only the test cases
// that actually need those lock IDs. Their workers still contend within a case.
async function serializeWorkers(client) {
  await client.query('SELECT pg_advisory_lock(19018, 0)');
}

async function makeDue(db, source = SOURCE) {
  await db.query('UPDATE discovery_source_status SET next_attempt_at = now() WHERE source = $1', [source]);
}

async function isolated(t, last = Infinity) {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error('TEST_DATABASE_URL required');
  const schema = 'discovery_' + randomBytes(12).toString('hex');
  const setup = new Pool({ connectionString, max: 1 });
  const admin = await setup.connect();
  const pool = new Pool({ connectionString, options: '-c search_path=' + schema, max: 6 });
  let created = false;
  t.after(async () => {
    try {
      await pool.end();
      if (created) await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    } finally { admin.release(true); await setup.end(); }
  });
  await serializeWorkers(admin);
  await admin.query('CREATE SCHEMA ' + schema);
  created = true;
  await migrate(pool, 1, last);
  return { pool, schema };
}

module.exports = { migrate, serializeWorkers, makeDue, isolated };
