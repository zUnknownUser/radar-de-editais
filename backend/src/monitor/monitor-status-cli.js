'use strict';
const { Pool } = require('pg');
const { snapshot } = require('./monitor-status');
async function main(args, env) {
  if (args.length) throw new Error('Usage: node src/monitor/monitor-status-cli.js');
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED');
  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try { console.log(JSON.stringify(await snapshot(pool), null, 2)); }
  finally { await pool.end(); }
}
if (require.main === module) main(process.argv.slice(2), process.env).catch(() => {
  console.error('Status unavailable; check arguments and configuration.');
  process.exitCode = 1;
});
module.exports = { main };
