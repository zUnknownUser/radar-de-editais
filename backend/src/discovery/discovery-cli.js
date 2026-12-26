'use strict';
const { Pool } = require('pg');
const { readDiscovery } = require('./read');

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('CONFIG');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try { console.log(JSON.stringify(await readDiscovery(pool, process.argv.slice(2), process.env.DISCOVERY_SOURCE), null, 2)); }
  finally { await pool.end(); }
}
if (require.main === module) main().catch(err => {
  console.error(['USAGE', 'NOT_FOUND', 'CONFIG'].includes(err.message) ? err.message : 'DISCOVERY_READ_ERROR');
  process.exitCode = 1;
});
