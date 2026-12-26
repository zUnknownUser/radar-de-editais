'use strict';

// Never echo the response headers. An unrepresentable delay suspends automatic
// retries instead of wrapping, shortening the requested wait or overflowing SQL.
class SourceUnavailable extends Error {
  constructor(status, retryAfter) {
    super(status === 429 ? 'DISCOVERY_RATE_LIMIT' : 'DISCOVERY_RESPONSE');
    if (typeof retryAfter !== 'string') return;
    const value = retryAfter.trim();
    if (/^\d+$/.test(value)) {
      const seconds = Number(value);
      if (seconds > Date.parse('9999-12-31T23:59:59Z') / 1000) this.retryAt = 'infinity';
      else this.retrySeconds = seconds;
    } else {
      const date = new Date(value);
      if (date.getUTCFullYear() >= 1970 && date.getUTCFullYear() <= 9999 && date.toUTCString() === value)
        this.retryAt = date.toISOString();
    }
  }
}

module.exports = { SourceUnavailable };
