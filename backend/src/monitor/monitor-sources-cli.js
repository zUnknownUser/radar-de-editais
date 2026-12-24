'use strict';
const { Pool } = require('pg');
const { register, setEnabled } = require('./monitor-sources');
async function main(args, env) {
  const [action, ...rest] = args;
  const usage = 'Uso: register URL_HTTPS HOST INTERVALO_SEGUNDOS | enable UUID | disable UUID | list';
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED');
  if (!(action === 'register' && rest.length === 3 && /^[0-9]+$/.test(rest[2])) && !(['enable','disable'].includes(action) && rest.length === 1) && !(action === 'list' && rest.length === 0)) throw new Error(usage);
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    let result;
    if (action === 'register') result = await register(pool, rest[0], rest[1], Number(rest[2]));
    else if (action === 'list') result = (await pool.query('SELECT id,url,allowed_host,interval_seconds,enabled,next_check_at,last_checked_at,last_error FROM monitored_sources ORDER BY url')).rows;
    else result = await setEnabled(pool, rest[0], action === 'enable');
    console.log(JSON.stringify(result, null, 2));
  } finally { await pool.end(); }
}
if (require.main === module) main(process.argv.slice(2), process.env).catch(error => {
  const known = /^(SOURCE_URL|SOURCE_INTERVAL|SOURCE_STATE|SOURCE_NOT_FOUND|DATABASE_URL_REQUIRED|Uso:)/.test(error.message);
  console.error(known ? error.message : 'Falha no cadastro ou banco; verifique configuracao e duplicatas.');
  process.exitCode = 1;
});
module.exports = { main };
