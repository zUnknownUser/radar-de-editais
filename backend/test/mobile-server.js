'use strict';
// Local synthetic-data probe only; never import from production.
if (process.env.RADAR_MOBILE_TEST !== '1' || process.env.DATABASE_URL !== 'postgres://postgres:radar-test-only@127.0.0.1:55432/postgres') throw new Error('Test database required');
const { Pool } = require('pg');
const { repository } = require('../src/repository');
const { createApp } = require('../src/app');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const verify = async token => {
  if (!['test-a', 'test-b'].includes(token)) throw Object.assign(new Error('unauthorized'), { code: 'auth/invalid-id-token' });
  return { uid: 'mobile-probe-' + token };
};
const app = createApp({ repo: repository(pool), verify });
app.listen({ host: '127.0.0.1', port: 3001 }).then(() => console.log('probe ready'));
const stop = async () => { await app.close(); await pool.end(); };
process.on('SIGTERM', stop);
