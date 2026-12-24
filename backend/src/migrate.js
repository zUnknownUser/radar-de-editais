'use strict';
const { Pool } = require('pg');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
async function main() {
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const client = await pool.connect();
try {
await client.query('SELECT pg_advisory_lock(19031701)');
await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
const dir = join(__dirname, '..', 'migrations');
const files = readdirSync(dir).filter(f => /^\d+.*\.sql$/.test(f)).sort();
for (const name of files) {
const sql = readFileSync(join(dir, name), 'utf8');
const hash = createHash('sha256').update(sql).digest('hex');
const existing = await client.query('SELECT sha256 FROM schema_migrations WHERE name=$1', [name]);
if (existing.rowCount) {
if (existing.rows[0].sha256 !== hash) throw new Error('Migration changed: ' + name);
continue;
}
await client.query('BEGIN');
try {
await client.query(sql);
await client.query('INSERT INTO schema_migrations(name, sha256) VALUES($1,$2)', [name, hash]);
await client.query('COMMIT');
console.log('Applied', name);
} catch (err) {
await client.query('ROLLBACK');
throw err;
}
}
} finally {
await client.query('SELECT pg_advisory_unlock(19031701)').catch(() => {});
client.release();
await pool.end();
}
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
