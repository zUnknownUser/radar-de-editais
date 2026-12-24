'use strict';
// One renewal at a time. A false result or any error makes the lease uncertain.
function startHeartbeat(renewLease, intervalMs = 60000) {
  if (typeof renewLease !== 'function' || !Number.isSafeInteger(intervalMs) || intervalMs < 1) throw new Error('HEARTBEAT_CONFIG');
  let stopped = false, healthy = true, timer = null, pending = Promise.resolve();
  function schedule() {
    timer = setTimeout(() => {
      timer = null;
      pending = (async () => {
        try { if (!await renewLease()) healthy = false; } catch (_) { healthy = false; }
        if (!stopped && healthy) schedule();
      })();
    }, intervalMs);
  }
  schedule();
  return {
    isHealthy: () => healthy,
    async stop() {
      stopped = true;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      await pending;
      return healthy;
    }
  };
}
module.exports = { startHeartbeat };
