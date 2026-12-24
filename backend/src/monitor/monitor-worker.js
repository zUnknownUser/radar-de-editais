'use strict';
const { Pool } = require('pg');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { sourceUrl } = require('../ingestion/fetch');
const { runOne } = require('./monitor');

function config(env) {
  if (!env.DATABASE_URL || !env.RADAR_PDF_ARCHIVE || !path.isAbsolute(env.RADAR_PDF_ARCHIVE) || !env.RADAR_MONITOR_HOSTS) throw new Error('MONITOR_CONFIG');
  const hosts = env.RADAR_MONITOR_HOSTS.split(',').map(h => h.trim().toLowerCase());
  if (hosts.some(h => !h)) throw new Error('MONITOR_CONFIG');
  for (const host of hosts) sourceUrl(`https://${host}/`, host);
  return { databaseUrl: env.DATABASE_URL, archiveDir: env.RADAR_PDF_ARCHIVE, allowedHosts: new Set(hosts) };
}

async function work({ run, signal, delay = (ms, signal) => sleep(ms, undefined, { signal }), log = () => {} }) {
  let failures = 0;
  while (!signal.aborted) {
    let ms;
    try {
      const result = await run();
      failures = 0;
      if (result.status !== 'idle') log(result);
      ms = result.status === 'idle' ? 30000 : 5000;
    } catch (_) {
      failures = Math.min(failures + 1, 7);
      log({ status: 'worker_error' });
      ms = Math.min(300000, 5000 * 2 ** (failures - 1));
    }
    if (signal.aborted) break;
    try { await delay(ms, signal); } catch (error) { if (!signal.aborted) throw error; }
  }
}

async function main() {
  const settings = config(process.env);
  if (!(await fs.stat(settings.archiveDir)).isDirectory()) throw new Error('MONITOR_ARCHIVE');
  await fs.access(settings.archiveDir, require('node:fs').constants.W_OK);
  const pool = new Pool({ connectionString: settings.databaseUrl, max: 2, connectionTimeoutMillis: 5000 });
  pool.on('error', () => console.error('Monitor database connection error'));
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    await pool.query('SELECT 1');
    console.log('Monitor worker started');
    await work({
      run: () => runOne(pool, settings),
      signal: controller.signal,
      log: result => console.log(JSON.stringify(result))
    });
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await pool.end();
  }
}

if (require.main === module) main().catch(() => { console.error('Monitor startup failed; check configuration and dependencies'); process.exitCode = 1; });
module.exports = { config, work };
