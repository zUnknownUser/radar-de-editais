'use strict';
const { Pool } = require('pg');
const { listPending, show, page } = require('./monitor-queue');
async function main(args, env) {
  const [action, ...rest] = args;
  const valid = (action === 'list' && rest.length <= 1) ||
    (action === 'show' && rest.length === 1) ||
    (action === 'page' && rest.length === 2 && /^[1-9][0-9]*$/.test(rest[1]));
  if (!valid) throw new Error('Uso: list [CURSOR] | show ID | page ID NUMERO');
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED');
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    let result;
    if (action === 'list') result = await listPending(pool, rest[0] || null);
    else if (action === 'show') result = await show(pool, rest[0]);
    else result = await page(pool, rest[0], Number(rest[1]));
    if (result === null) throw new Error('QUEUE_NOT_FOUND');
    console.log(JSON.stringify(result, null, 2));
  } finally { await pool.end(); }
}
if (require.main === module) main(process.argv.slice(2), process.env).catch(error => {
  const known = /^(QUEUE_ID|QUEUE_PAGE|QUEUE_NOT_FOUND|DATABASE_URL_REQUIRED|Uso:)/.test(error.message);
  console.error(known ? error.message : 'Falha na consulta; verifique a configuracao.');
  process.exitCode = 1;
});
module.exports = { main };
