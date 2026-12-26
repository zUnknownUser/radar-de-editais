'use strict';
const { setTimeout: delay } = require('node:timers/promises');
const { work: searchWork, options: searchOptions } = require('./search/worker');
const { searchStore } = require('./search/store');
const { discoveryOptions } = require('./discovery/server-options');
const { Pool } = require('pg');
const { initializeApp } = require('firebase-admin/app');
const { firebaseOptions } = require('./firebase-config');
const { getAuth } = require('firebase-admin/auth');
const { repository } = require('./repository');
const { createApp } = require('./app');
async function main() {
if (!process.env.DATABASE_URL || !process.env.FIREBASE_PROJECT_ID) throw new Error('Missing configuration');
if (process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Auth emulator is not allowed in server');
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 5000 });
pool.on('error', () => console.error({ event: 'idle_database_connection_failed' }));
try {
const repo = repository(pool);
await repo.ready();
const searches = searchStore(pool);
await searches.ready();
const firebase = initializeApp(firebaseOptions(process.env));
  await firebase.options.credential.getAccessToken();
const auth = getAuth(firebase);
  const discovery = await discoveryOptions(process.env, pool);
  const app = createApp({ repo, searches, verify: token => auth.verifyIdToken(token, true), ...discovery });
  const workerOptions = await searchOptions(process.env);
  const workerStop = new AbortController();
await app.listen({ host: process.env.HOST || '127.0.0.1', port });
console.log('API listening');
  const worker = (async () => {
    while (!workerStop.signal.aborted) {
      try { await searchWork(pool, workerOptions, workerStop.signal); }
      catch (_) { if (!workerStop.signal.aborted) console.error({ event: 'search_worker_failed' }); }
      if (!workerStop.signal.aborted) await delay(15000, undefined, { signal: workerStop.signal }).catch(() => {});
    }
  })();
  let stopping;
  const stop = () => {
    if (!stopping) {
      workerStop.abort();
      stopping = (async () => { await app.close(); await worker; await pool.end(); })();
    }
    return stopping;
  };
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
} catch (err) { await pool.end(); throw err; }
}
main().catch(() => { console.error('Startup failed; check configuration and dependencies'); process.exitCode = 1; });
