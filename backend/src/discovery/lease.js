'use strict';

async function tryAcquire(client, lockId) {
  const result = await client.query('SELECT pg_try_advisory_lock(19017, $1::integer) AS acquired', [lockId]);
  return result.rows[0].acquired;
}

async function release(client, lockId) {
  const result = await client.query('SELECT pg_advisory_unlock(19017, $1::integer) AS released', [lockId]);
  return result.rows[0].released;
}

module.exports = { tryAcquire, release };

