'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { config, work } = require('../src/monitor/monitor-worker');

test('worker configuration requires an absolute archive and explicit valid hosts', () => {
  const valid = { DATABASE_URL: 'postgres://localhost/test', RADAR_PDF_ARCHIVE: '/tmp/archive', RADAR_MONITOR_HOSTS: ' GOV.BR,example.org ' };
  assert.deepEqual([...config(valid).allowedHosts], ['gov.br', 'example.org']);
  for (const patch of [{ DATABASE_URL: '' }, { RADAR_PDF_ARCHIVE: 'relative' }, { RADAR_MONITOR_HOSTS: '' }, { RADAR_MONITOR_HOSTS: 'gov.br,' }, { RADAR_MONITOR_HOSTS: '127.0.0.1' }, { RADAR_MONITOR_HOSTS: 'gov.br/path' }]) {
    assert.throws(() => config({ ...valid, ...patch }));
  }
});

test('worker retries infrastructure errors with bounded backoff and resets after success', async () => {
  const controller = new AbortController();
  const waits = [], events = [];
  let calls = 0;
  await work({
    signal: controller.signal,
    run: async () => {
      calls++;
      if (calls <= 2) throw new Error('secret must not be logged');
      return { status: calls === 3 ? 'changed' : 'idle' };
    },
    log: event => events.push(event),
    delay: async ms => { waits.push(ms); if (waits.length === 4) controller.abort(); }
  });
  assert.equal(calls, 4);
  assert.deepEqual(waits, [5000, 10000, 5000, 30000]);
  assert.deepEqual(events, [{ status: 'worker_error' }, { status: 'worker_error' }, { status: 'changed' }]);
});

test('shutdown waits for an in-flight run and never starts another', async () => {
  const controller = new AbortController();
  let finish, calls = 0, delays = 0;
  const running = work({ signal: controller.signal, run: () => { calls++; return new Promise(resolve => { finish = resolve; }); }, delay: async () => { delays++; } });
  controller.abort();
  finish({ status: 'changed' });
  await running;
  assert.equal(calls, 1);
  assert.equal(delays, 0);
});

test('shutdown interrupts idle sleep', async () => {
  const controller = new AbortController();
  let calls = 0;
  const running = work({ signal: controller.signal, run: async () => { calls++; return { status: 'idle' }; } });
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await running;
  assert.equal(calls, 1);
});
