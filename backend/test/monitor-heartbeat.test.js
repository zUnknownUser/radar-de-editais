'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { startHeartbeat } = require('../src/monitor/monitor-heartbeat');
test('heartbeat serializes renewal and stop joins an in-flight call', async () => {
  let called, release, calls = 0, stopped = false;
  const started = new Promise(resolve => { called = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const hb = startHeartbeat(async () => { calls++; called(); return gate; }, 5);
  await started;
  await delay(30);
  assert.equal(calls, 1);
  const done = hb.stop().then(value => { stopped = true; return value; });
  await delay(30);
  assert.equal(stopped, false);
  assert.equal(calls, 1);
  release(true);
  assert.equal(await done, true);
  await delay(30);
  assert.equal(calls, 1);
  assert.equal(await hb.stop(), true);
});
for (const result of ['false', 'error']) {
  test(`heartbeat stops fail-closed on ${result}`, async () => {
    let called;
    const started = new Promise(resolve => { called = resolve; });
    const hb = startHeartbeat(async () => { called(); if (result === 'error') throw new Error('db'); return false; }, 5);
    await started;
    await delay(0);
    assert.equal(hb.isHealthy(), false);
    assert.equal(await hb.stop(), false);
  });
}
test('heartbeat can be cancelled before first renewal', async () => {
  let calls = 0;
  const hb = startHeartbeat(async () => { calls++; return true; }, 30);
  assert.equal(await hb.stop(), true);
  await delay(40);
  assert.equal(calls, 0);
  assert.throws(() => startHeartbeat(() => true, 0), /HEARTBEAT_CONFIG/);
});
