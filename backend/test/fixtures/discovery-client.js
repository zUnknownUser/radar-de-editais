'use strict';
const { EventEmitter } = require('node:events');

function fakeClient({ wait, failOn } = {}) {
  const calls = [];
  return Object.assign(new EventEmitter(), {
    getTransactionStatus: () => 'I',
    calls,
    async query(sql, params) {
      calls.push([sql, params]);
      if (failOn && sql.includes(failOn)) throw new Error('db');
      if (sql.includes('pg_try_advisory_lock')) return { rows: [{ acquired: true }] };
      if (sql.includes('pg_advisory_unlock')) return { rows: [{ released: true }] };
      if (sql.includes('AS wait_ms') && wait !== undefined) return { rows: [{ wait_ms: wait, latest_attempt_id: '3' }] };
      if (sql.includes('INSERT INTO discovery_attempts')) return { rows: [{ latest_attempt_id: '4' }] };
      return { rows: [], rowCount: 1 };
    }
  });
}

module.exports = { fakeClient };
