'use strict';
// Snapshot only: this does not prove the worker is alive.
async function snapshot(pool) {
  if (!pool || typeof pool.query !== 'function') throw new Error('MONITOR_STATUS_POOL');
  const result = await pool.query(`
    SELECT now() AS as_of,
      (SELECT json_build_object(
        'enabled', (count(*) FILTER (WHERE enabled))::text,
        'disabled', (count(*) FILTER (WHERE NOT enabled))::text,
        'claimable_due', (count(*) FILTER (WHERE enabled AND next_check_at <= now() AND (lease_until IS NULL OR lease_until <= now())))::text,
        'active_leases', (count(*) FILTER (WHERE enabled AND lease_until > now()))::text,
        'expired_leases', (count(*) FILTER (WHERE enabled AND lease_until <= now()))::text,
        'failing', (count(*) FILTER (WHERE enabled AND consecutive_failures > 0))::text,
        'never_completed_check', (count(*) FILTER (WHERE enabled AND last_checked_at IS NULL))::text,
        'oldest_claimable_due_at', min(next_check_at) FILTER (WHERE enabled AND next_check_at <= now() AND (lease_until IS NULL OR lease_until <= now())),
        'most_recent_completed_check_at', max(last_checked_at) FILTER (WHERE enabled)
      ) FROM monitored_sources) AS sources,
      (SELECT json_build_object(
        'pending', (count(*) FILTER (WHERE review_state = 'pending'))::text,
        'reviewed', (count(*) FILTER (WHERE review_state = 'reviewed'))::text,
        'dismissed', (count(*) FILTER (WHERE review_state = 'dismissed'))::text,
        'oldest_pending_at', min(first_seen_at) FILTER (WHERE review_state = 'pending')
      ) FROM monitor_discoveries) AS discoveries`);
  return result.rows[0];
}
module.exports = { snapshot };
